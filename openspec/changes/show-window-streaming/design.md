## Context

`show_window` content crosses three hops, each with its own ceiling today:

1. **Agent → stdio adapter** (MCP over stdio). The adapter's zod schema refuses
   `html` over 512 KiB and `data` over 64 KiB; `readWindowDocument` refuses an
   `html_file` over 512 KiB.
2. **Adapter → server** (control socket). One `show_window` control request
   carries the whole document, within `CONTROL_MAX_LARGE_FRAME_BYTES` (3.25 MiB,
   sized for a 512 KiB document whose JSON escaping can grow it sixfold). The
   server-core store refuses agent HTML over 512 KiB and data over 64 KiB
   (`window_too_large`).
3. **Server → client** (Terminay protocol over IPC, WebSocket or WebRTC).
   `app-windows.content` answers with the whole document and data as one binary
   body, bounded by `maxBodyBytes` (~8 MiB). On a remote or mobile connection
   one multi-megabyte body holds the connection's queue while it moves.

`show_window` itself already returns synchronously after `AppWindowService.open`
or `replace`; nothing waits on a client. The spec does not yet say so.

Precedents: attachments travel view → server in acknowledged 256 KiB parts
(ADR-0046); the file viewer reads files in ranges (`MAX_FILE_CONTENT_RANGE_BYTES`);
the mirror sends snapshots in parts. The window host already draws an
`AttachmentSendBar` (progress and Cancel) outside the sandbox.

Facts from the code that shape the design:

- `host.ts` builds a fresh `AppWindowControlAdapter` on **every request**
  (`createMcpAppWindowAdapter().bound()`), so any state kept inside the adapter
  dies with the request.
- `createTerminalControlAdapter` attaches pending window model context to every
  successful result except `list_connected_tools`.
- The dispatcher runs the permission gate **before** the handler, and an Ask
  prompt holds the request for the approval's lifetime, not a timer.
- `mcp-permissions` requires every operation except `get_mcp_capabilities` to
  belong to a permission group (`mcp-app-control.test.mjs` checks this).

Boundaries crossed: the **agent-process / server boundary** (ADR-0045: the
adapter reads the file, the server never sees the path), the **terminal-session
and project boundaries** (staged parts and window records belong to one
terminal in one project), the **MCP permission boundary** (ADR-0031/0072: a
group per operation), and the **sandbox boundary** (progress and Stop are
workspace chrome a view cannot reach).

## Goals / Non-Goals

**Goals:**

- No size limit on `html`, `html_file` or `data` for agent-authored windows.
- Content moves in bounded parts on both the control socket and the client
  protocol, so no hop needs a large frame and other traffic interleaves.
- A progress bar and Stop while a large window loads; a clear stopped state.
- `show_window` returns once the window exists, whatever the clients do.

**Non-Goals:**

- The 4 MiB bound on an MCP App's UI resource (`mcp-app-gateway`) is unchanged.
- Persisting window documents outside the window record (ADR-0076) is unchanged:
  the record still holds the document (see Risks).
- Rendering a document progressively as it arrives. The view starts once the
  whole content has arrived; HTML and its injected `data` are not meaningful
  half-loaded.
- Mirror snapshot sizing. A view whose snapshot is too large to mirror already
  says so on the observer (existing `too-large` state).
- The `write` scope of `app-windows.content`. A read-only observer still cannot
  read a window's policy and mirrors without one, as today.

## Decisions

### 1. Adapter → server: staged parts through an internal control operation

The adapter sends `html` and serialised `data` larger than 256 Ki UTF-16 code
units as consecutive `stage_window_content` requests, then calls `show_window`
with `html_upload` / `data_upload` naming them. Smaller content stays inline in
`show_window`, so the common case is unchanged. A part boundary never splits a
surrogate pair (the cut moves back one unit), so each part is well-formed text.

Wire contract of `stage_window_content`: params `{ upload?: string, text: string }`.
`text` is 1 to 262,144 code units. Without `upload` it starts a new upload and
answers `{ upload, length }`; with `upload` it appends to that upload, which
must exist and belong to the caller's terminal and project, else `not_found`.
`show_window` takes exactly one of `html` and `html_upload`, and at most one of
`data` and `data_upload`; anything else is `bad_request`.

- The operation joins `CONTROL_INTERNAL_OPERATIONS` (plumbing, never a tool,
  never in `get_mcp_capabilities`), `CONTROL_LARGE_FRAME_OPERATIONS` (a part can
  escape to ~1.5 MiB of JSON, inside the existing 3.25 MiB frame) and
  `CALLING_TERMINAL_OPERATIONS` (a chat gets `unsupported_op`). It needs `write`
  scope.
- **Permission:** it belongs to the `appWindows` group, so `mcp-permissions`
  holds unchanged. The gate treats it as an *unprompted* operation: Never allow
  refuses it with `permission_denied`; Allow and Ask let it through without a
  prompt. Twelve prompts for one image would be absurd, and the `show_window`
  request that uses the parts is gated as before. A bot capability already
  bypasses Ask, so nothing changes there.
- **Store lifetime:** a `WindowContentStaging` object is created once by the
  MCP host, next to the window store, and handed to each per-request adapter.
  Entries are keyed by upload id and hold their terminal session id and project
  id; `show_window` resolves them only for the same pair, so a project move
  makes them unreachable. An entry is consumed once and expires 60 s after its
  terminal last sent a part (any part, so a document waits while its data
  follows). A terminal holds at most four; past that its oldest entry nothing
  holds is dropped, and if every one is held the new part is refused. Because
  staging never asks, what waits is bounded: 256 Mi code units a terminal and
  512 Mi for the server, past which a part is refused with `limit_exceeded`.
  A held entry is sealed, so the user approves exactly what will be shown.
- **Approval wait:** the terminal control adapter wraps dispatch; for a
  `show_window` naming uploads it *holds* them (no expiry) for the duration of
  the dispatch, then releases them, restarting their 60 s clock. A prompt that
  takes minutes therefore never loses the parts.
- **Model context:** `stage_window_content` is excluded from
  `takeModelContext`, like `list_connected_tools`.
- `data_upload` is joined and `JSON.parse`d on the server; failure is
  `bad_request`.

*Alternatives:* raising the frame ceilings (moves the cap, and a single huge
frame blocks the socket); sending the path to the server (violates ADR-0045);
a group-less operation (violates `mcp-permissions`); a prompted operation (one
prompt per part); streaming parts straight into a half-created window (visible
half-made to clients, and complicates replace).

### 2. Adapter's file read

`readWindowDocument` keeps opening with `O_NONBLOCK` and checking `isFile()` on
the open handle, then reads the whole file from **that handle**
(`handle.readFile()`), never by path. A file whose decoded text would exceed the
JavaScript string limit fails as `html_file is too large to read`, a bounded
error, rather than crashing the adapter.

### 3. Server → client: ranged `app-windows.content`

`app-windows.content` accepts optional `offset`, `length` and `revision`:

- With `offset` present, `offset` and `length` must be non-negative safe
  integers, `length` at most 256 KiB (`MAX_APP_WINDOW_CONTENT_PART_BYTES`) and
  may be 0, and `offset` at most `total`; otherwise `validation`. A `revision`
  that differs from the window's `contentRevision` answers `conflict`. The answer
  is `{ window, csp?, permissions?, total, revision }` with the body holding
  bytes `[offset, min(offset + length, total))` of the encoded content body (the
  same JSON the whole-body answer carries).
- Without `offset` it answers the whole body as before; `revision` is ignored.

The server encodes the content body once per window and revision and keeps the
bytes on the window, dropping them when the content changes or after 30 s
without a ranged read, so an idle or minimised window holds only its record.

`AppWindowClient.load(windowId, { signal, onProgress })` reads parts one at a
time into a buffer sized from the first answer's `total`, checks each answer
(same `total` and `revision`, body length equal to what was asked or to what
remains, never zero while bytes remain), then decodes once. A `conflict` restarts
from 0, at most three times, then fails. If the first answer has no `total` (a
server without ranged reads) its body is the whole content. `content()` is
implemented with `load`. `policy(windowId)` makes one zero-length ranged read
and returns `csp` and `permissions`, ignoring any body an older server sends.

*Alternatives:* a server-push stream (a new subscription and backpressure
contract for one feature); larger parts (worse interleaving on mobile); a
capability flag (unnecessary — an older server ignores `offset`).

### 4. Renderer: progress, Stop and stopped state

`AppWindowView` replaces `client.content()` with `client.load()` under an
`AbortController` that the effect's cleanup aborts, so closing the window,
losing control, or a new revision stops further reads. State is
`{ phase: 'loading', received, total } | { phase: 'stopped', received, total }`.

- The load bar appears only when `total` exceeds one part. It is workspace
  chrome below (or, before the first view, in place of) the frame: "Loading
  window", `formatSize(received)` of `formatSize(total)`, a shared design-system
  `Progress` and a `Button` "Stop".
- Stop aborts. With no view running, the body shows a design-system `Banner`:
  "Loading stopped", "1.2 MB of 3 MB arrived.", action "Load again". With a view
  running (an MCP App whose tool result arrived, say), the view stays and the
  strip says the same.
- A new content revision clears the stopped state and loads again.
- A failed part, as today, shows "This window could not be loaded."

The design system gains `Progress` (a token-styled native `progress` with an
accessible label), used here and by `AttachmentSendBar`, with a kitchen sink
entry. New CSS uses `--tds-*` tokens only.

`AppWindowMirror` calls `client.policy()` instead of `content()`.

### 5. Size caps removed

`MAX_AGENT_WINDOW_HTML_BYTES`, `MAX_APP_WINDOW_DATA_BYTES` and their
`MAX_WINDOW_*` mirrors in the server are deleted; `window_too_large` remains for
MCP App resources. The adapter's description says documents and data have no
size limit, so an agent inlines an image at full quality.

## Risks / Trade-offs

- [A large document is held in server memory, and the whole window record —
  document included — is serialised and durably rewritten on every record
  change, minimise and restore included (ADR-0076, ADR-0088); a restart reads it
  back synchronously] → Bounded by what the agent chose to show. For a few MB
  this is milliseconds. Splitting the document out of the record is a
  follow-up, not part of this change; a large-window restart test guards
  correctness.
- [Peak memory of several copies while a window is created or encoded] → The
  encoded body is dropped when idle; staging buffers are released on use.
- [Decoding a very large body, building the view document and posting it to
  the frame on the renderer's main thread] → The transfer itself yields between
  parts; the final decode and parse are native and proportional to size.
  Progressive rendering is a non-goal.
- [A terminal keeps parts alive by trickling one part every 59 s] → Four uploads
  per terminal; refused outright under Never allow; it is the user's own agent.
- [Staging has no prompt] → It shows nothing and is usable only by the same
  terminal's gated `show_window`.
- [A replaced agent window fetches during the old view's 150 ms teardown grace]
  → The aborting cleanup stops the stale load after at most one part.

## Migration Plan

No data migration: window records keep their shape. Mixed versions: an older
server ignores `offset` and answers with the whole body, which the new client
accepts; an older client never sends `offset` and receives the whole body,
which works while the content fits a protocol body (~8 MiB) and otherwise shows
"could not be loaded". Rollback is a revert.

## Open Questions

- ADR-0045 decision 1 bounds the adapter's read "to the same size as an inline
  document". With no inline bound that clause is superseded; ADR-0213 records it.
