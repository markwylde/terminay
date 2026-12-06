## Why

Quitting Terminay while the desktop host is still writing a recording abandons
that recording: its writer is never finalized, so the last chunk buffered in the
cast stream is lost and the sidecar keeps saying `recording` until the next
start's recovery rewrites it. The server-owned recorder already finalizes active
recordings on shutdown; the desktop host's own recorder, which writes casts under
the configured recordings directory, does not. Its tail is lost on every quit.

## What Changes

- The desktop recording service gains a shutdown that finalizes every recording
  it is still writing as `interrupted`, flushes each cast stream, and waits for
  the bytes to reach disk.
- A terminal exit is mapped to its recording state: a terminal the quit ends, or
  one that cannot be reattached, finalizes as `interrupted`; a terminal that
  exits on its own stays `completed`. Both the server-owned and desktop recorders
  use the same mapping.
- The desktop graceful-quit path finalizes the recording service after terminals
  and the other services have stopped, and one recording that will not finalize
  does not stop the rest.
- A regression test runs the real quit path with an active recording and proves
  the recording ends `interrupted` with its decoder tail on disk, plus tests for
  the exit-reason mapping, a clean exit, and a quit that ends terminals.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `recording`: a graceful host quit finalizes active recordings as interrupted
  and flushes them, and a cleanly-exited terminal keeps its completed state.

## Impact

- `electron/recording/service.ts` (adds a shutdown/finalize-all operation).
- `electron/desktopShutdown.ts` (runs it as part of graceful quit).
- `electron/main.ts` (passes the desktop recording service to the shutdown).
- `scripts/recording-service.test.mjs` and `scripts/desktop-shutdown.test.mjs`
  (regression and ordering tests), and the `test:recording-service` gate.
- No protocol, storage-format, or user-facing UI change.
