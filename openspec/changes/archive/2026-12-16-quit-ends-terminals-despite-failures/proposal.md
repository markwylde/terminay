## Why

A person who chooses **Quit and End Terminals** expects every terminal, and every MCP capability those terminals hold, to be gone when Terminay closes. Today a single failure while ending terminals defeats that choice (issue #741). If the server's terminal service fails to end, the session holder is never told to end its shells. The desktop then skips the rest of its shutdown: saved MCP capabilities are not forgotten, the MCP endpoint and remote access are not stopped, and the server shuts down by detaching from the holder. Terminay quits anyway, and the shells keep running in the background with their capabilities still saved for the next start.

## What Changes

- The server's `endAllTerminalSessions` attempts every step, as its `shutdown` already does: the terminal service, then the session holder's `endAll`, then discarding stale terminal state. A failure in one step no longer skips the later ones; the failures are raised once all have run.
- The desktop shutdown attempts every step on the end-terminals path: ending terminal sessions, forgetting saved MCP capabilities, then stopping the MCP host, remote exposure and the server terminal authority. A failure in one no longer skips the others, and each stop finishes before diagnostics and logs close.
- Any failure is still recorded in desktop diagnostics as `local-server.failed`, and the shutdown is not reported as clean. Terminay still quits.
- The desktop shutdown sequence moves out of `electron/main.ts` into `electron/desktopShutdown.ts` so it can be tested directly.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: adds a requirement that quitting and ending terminals completes every step even when one fails.

This requirement builds on the **Quit and End Terminals** choice introduced by the pending `terminals-survive-restart` change. Archive this change after that one.

## Impact

- `packages/server-core/src/composition.ts`: `endAllTerminalSessions`.
- `electron/desktopShutdown.ts` (new) and `electron/main.ts`: the desktop graceful shutdown.
- Tests: `packages/server-core/test/end-all-terminal-sessions.test.mjs` (new), `scripts/desktop-shutdown.test.mjs` (new, run by `npm run test:terminals-survive-restart`), `scripts/app-quit-plan.test.mjs`.
- No protocol, renderer, or persisted-state change.
