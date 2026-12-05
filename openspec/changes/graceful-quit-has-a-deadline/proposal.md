## Why

When one step of Terminay's quit never finishes — an MCP socket or a session holder call that never answers — Cmd+Q does nothing, and pressing it again does nothing either. The person has to force-kill the app (#740).

The desktop's graceful quit holds Electron's `before-quit` until `runDesktopShutdown` settles, with no overall deadline, and cancels every later `before-quit` while it waits. A step that never settles therefore holds the quit forever.

## What Changes

- Desktop graceful shutdown has an overall deadline of 15 seconds from when shutdown begins (after any quit confirmation). When it passes, Desktop logs the overrun and stops holding the quit, whatever is still pending.
- The issue suggested about 10 seconds; 15 seconds is chosen because a healthy Quit and End Terminals can spend about 9 seconds in kill grace periods alone.
- When the person chose to end terminals, saving MCP capabilities stops and those saved for terminals are forgotten at the deadline too, so a hung terminal-ending step cannot leave them to be restored on the next start. This bounds the in-flight `quit-ends-terminals-despite-failures` requirement that every step completes: steps are still all attempted, but the quit no longer waits past the deadline for them.
- Once the deadline has passed, a later quit is not cancelled.
- A shutdown that settles after the deadline does not quit a second time; a late failure is still logged.
- A shutdown that settles in time quits at once, as now; the deadline timer is cleared and never holds the process open.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: adds requirements that graceful shutdown on quit is bounded by a deadline, that saved MCP capabilities are forgotten at that deadline on an End quit, and how repeated quits behave around it.

## Impact

- `electron/gracefulQuit.ts`: the before-quit handler races the shutdown against a deadline.
- `electron/desktopShutdown.ts`: a small `abandonDesktopShutdown` that forgets saved MCP capabilities when terminals are being ended.
- `electron/main.ts`: passes `abandonDesktopShutdown` as the handler's deadline hook; the overrun is logged through the existing `onShutdownError` path.
- `scripts/task9-graceful-shutdown.test.mjs`: reproduction and regression tests.
- No change to `runDesktopShutdown`'s steps, ordering or failure recording.
