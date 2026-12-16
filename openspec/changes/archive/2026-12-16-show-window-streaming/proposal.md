## Why

An agent asked to show one generated 1024×1024 PNG (2.2 MB, ~3 MB as an inlined
base64 page) was refused with `bad_request: html_file must be at most 512 KiB`
(#1290). The window is sandboxed with no filesystem, so inlining is the only way
to show a local image, and the agent had to re-encode the image as a lossy JPEG
to get under the cap. That changes what the user asked to see. The 64 KiB cap on
`data` is the same friction for a saved design fed a large table.

Underneath, a window's whole document travels as one control request from the
agent's adapter and as one protocol body to the client that shows it. Each hop
has a frame ceiling, and a single multi-megabyte body would hold up everything
else on a remote or mobile connection while it moved.

## What Changes

- `show_window` takes an `html` document, an `html_file`, and `data` of any
  size. The 512 KiB and 64 KiB caps are removed from the adapter's schema, its
  file read, the dispatcher, and the server's window store. An MCP App's UI
  resource keeps its own bound (out of scope).
- The stdio adapter sends a large document or large data to the server in parts
  through a new internal control operation, then opens the window by naming
  what it sent. The path never leaves the adapter (ADR-0045 continues).
- `show_window` returns as soon as the server has created the window. It never
  waits on any client to fetch or show it.
- A client fetches a window's content in ranged parts of at most 256 KiB, one
  request at a time, so terminal output, input and other windows keep flowing
  on the same connection, locally, remotely and on mobile.
- While a large window loads, the window shows a progress bar with how much has
  arrived and a **Stop** button. Stop cancels the transfer and leaves the window
  in a clear "stopped" state, with how much had loaded and a way to load it
  again. Nothing else in Terminay is affected.
- An observer mirroring a window reads its policy without downloading its
  document.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: `show_window` has no size limit on `html`, `html_file` or
  `data`; it carries large content to the server in parts and returns once the
  window exists, without waiting on a client. "App window tools" and
  "show_window loads a document from a file and carries data" are restated
  under new titles without their size scenarios.
- `terminal-app-windows`: window data has no size bound; a window's content is
  streamed to the view in parts; a loading window shows progress and can be
  stopped; a mirror reads the policy without the document.

## Impact

- `apps/terminay-server/src/mcp/`: `stdio.ts` (schema, description, staging),
  `windowDocument.ts` (unbounded read), `appWindowTools.ts` (parsing, staged
  parts), `appWindowAdapter.ts` (staging store), `controlEndpoint.ts` and
  `dispatcher.ts` (new internal operation, frame bounds).
- `packages/server-core/src/appWindows/`: caps removed for agent windows;
  ranged `app-windows.content` reads with a per-revision encoded body.
- `packages/client-core/src/appWindows.ts`: a streaming content loader with
  progress and cancellation; older servers that answer with a whole body still
  work.
- `src/workspace/appWindows/`: progress bar, Stop and stopped state in
  `AppWindowHost.tsx`; `AppWindowMirror.tsx` reads only the policy.
- New ADR-0213 superseding ADR-0045's size bound.
- Tests: server-core, client-core, server MCP (including the #1290
  reproduction), renderer unit tests, and E2E with screenshots.
