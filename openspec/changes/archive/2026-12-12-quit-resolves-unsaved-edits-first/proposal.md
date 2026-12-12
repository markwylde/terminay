## Why

A person with unsaved macro or workflow edits in Settings who presses Cmd+Q and answers **Keep Editing** expects Terminay to stay as it was, so they can save. Today it does not (issue #1037). The first `before-quit` marks Desktop as quitting and starts graceful shutdown at once. Windows are asked to close only on the final quit, after the local server, its terminal authority and the MCP endpoint have stopped. By then the project window can already be closed, Keep Editing leaves the edits with no server to save to, and `isQuitting` stays true. Reproducing it in the Electron E2E suite shows worse: Terminay can quit outright and the edits are lost.

## What Changes

- Once a quit is accepted (after any running-terminals question), and before graceful shutdown begins, Desktop closes its native auxiliary windows (Settings and Performance Log) one at a time. Settings with unsaved edits asks its existing **Discard Changes / Keep Editing** question then.
- **Keep Editing** cancels the whole quit: nothing has been shut down, project windows stay open, and the quit's state (confirmed, end-terminals choice, restart to update) is reset, so the next quit asks again and works. That includes a **Restart to update** quit, which stays available to choose again.
- Desktop is marked quitting, local dictation is stopped, and graceful shutdown begins only once every auxiliary window has closed. Neither the running-terminals confirmation nor the last-window close path marks Desktop quitting early any more.
- A repeated quit while auxiliary windows are being closed waits for that same pass rather than starting another.
- An auxiliary window that neither closes nor asks within 5 seconds, or that does not finish closing within 5 seconds after Discard Changes, is destroyed, so a hung renderer cannot keep Terminay from quitting.
- The ordering lives in a new `electron/unsavedEditsQuitGate.ts` so it can be tested without Electron.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: adds requirements that quitting resolves unsaved Settings edits before graceful shutdown, that Keep Editing cancels the quit entirely, and that an unanswering auxiliary window is bounded; clarifies that the unsaved-edits question is not an application close confirmation.

## Impact

- `electron/unsavedEditsQuitGate.ts` (new) and `electron/main.ts`: the `before-quit` sequence, `requestQuit`, and the Settings `will-prevent-unload` handler.
- Tests: `scripts/unsaved-edits-quit-gate.test.mjs` (new, run by `npm run test:terminals-survive-restart`), `scripts/task9-graceful-shutdown.test.mjs`, and Electron E2E in `e2e/macros.spec.ts`.
- No protocol, renderer, persisted-state, or UI change. The dialog's existing macro-only wording is unchanged.
