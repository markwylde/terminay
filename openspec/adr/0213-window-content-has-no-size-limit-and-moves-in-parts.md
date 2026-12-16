# ADR-0213: Window content has no size limit and moves in parts on every hop

Status: accepted, supersedes ADR-0045 in part
Date: 2026-12-16
Supersedes: ADR-0045 (decision 1's bound, "bounded to the same size as an inline document"; the read of one regular file per call, decisions 2–3, and the path never leaving the adapter continue)

## Context

`show_window` refused documents over 512 KiB and data over 64 KiB (#1290). An
agent showing one generated 2.2 MB PNG, inlined as a ~3 MB page because the view
has no filesystem, had to re-encode it as a lossy JPEG. The caps existed because
each hop moved the whole document as one message: one control request from the
stdio adapter, one protocol body to the client. A single multi-megabyte body
also holds up a remote or mobile connection's queue while it moves.

ADR-0045 bounded the adapter's file read to the size of an inline document.

## Decision

1. **Agent-authored window content has no size limit**: `html`, `html_file` and
   `data` alike.
2. **Adapter → server in parts.** Content over 256 Ki characters is staged with
   an internal control operation, one part per request, then named by the
   `show_window` request. Staged parts belong to the sending terminal and
   project, are used once, and expire, but never while the `show_window` naming
   them waits for approval. Staging is in the App windows group but never
   prompts: Never allow refuses it, and `show_window` is gated as before.
   Because staging never asks, what it keeps is bounded per terminal and per
   server, and a part past the bound is refused; this bounds what may wait
   unseen, not the size of a window. Parts a `show_window` waits on are sealed,
   so the user approves exactly what is shown. The path still never reaches the
   server.
3. **Server → client in ranged parts.** `app-windows.content` reads a byte range
   of at most 256 KiB of a pinned content revision. Clients read one part at a
   time, so other traffic interleaves, and show progress with a Stop that
   cancels further reads.
4. **`show_window` never waits on a client.** It returns once the window record
   exists.

Rejected alternatives: raising the frame and body ceilings (moves the cap, and
one huge message blocks a connection); sending the path to the server
(ADR-0045); a server-push stream to clients (a new backpressure contract for one
feature); a staging operation outside any permission group (every operation
belongs to one) or one that prompts (a prompt per part).

## Consequences

- An agent shows a local image at full quality, at any size.
- No hop needs a frame larger than it already allows; a new feature that moves
  window content follows the same part size.
- Very large documents live in server memory and in the window record
  (ADR-0076); that cost is the user's chosen content, not a cap.
- An older server that ignores ranges answers with the whole body; clients
  accept it, so versions interoperate without a capability flag.
