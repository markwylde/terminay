## Why

Quitting Terminay sometimes ends in a crash instead of a clean exit (#1436). The operating system records an abort, and Terminay's own diagnostics say nothing: the last record is a clean local server stop. It also fails unrelated pull requests, because the E2E test `canonical Desktop quits cleanly with a hydrated workspace` sees SIGABRT.

The cause is a terminal's shell that ends too late. Terminals normally run in the session holder, but Desktop runs them in its own process when the holder is turned off, as most of the E2E suite does. Its shutdown then signals each shell and reports the terminal ended without waiting for the process. An interactive `bash` ignores that signal, so it is always still running when Desktop's Node environment is torn down. If the shell then ends inside a window of a few milliseconds during the teardown, node-pty's native exit callback calls into JavaScript that can no longer run, throws `Napi::Error` with nothing to catch it, and the process aborts. A slow or busy machine widens the window.

The reconnect seen just before the abort in CI is unrelated: the renderer reconnects because the server closed its connection, and that happens on clean quits too.

## What Changes

- Desktop's quit waits until every terminal process it runs itself has ended and its exit has been delivered. A process still running is hung up, then killed after one second. The wait is two seconds at most.
- This covers open terminals and terminals closed just before the quit.
- Terminals the session holder keeps are not affected.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: adds a requirement that quitting waits for the terminal processes Desktop runs.

## Impact

- `packages/server-core/src/terminalService/nodePty.ts`: the factory knows which of its processes have not ended, and can end them.
- `electron/serverTerminalAuthority.ts`: keeps its terminal factory and waits at the end of `shutdown`.
- `e2e/canonical-runtime-convergence.spec.ts`: the quit test also asserts that no terminal process is left when Node's `exit` event fires.
