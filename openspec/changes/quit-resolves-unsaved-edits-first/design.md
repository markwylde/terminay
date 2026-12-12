## Context

`electron/main.ts` handles `before-quit` in three stages: plan the quit (ask about running terminals when needed), mark `isQuitConfirmed` / `isQuitting`, then stop local dictation and hand the event to `createGracefulQuitHandler`, which prevents the quit, runs `runDesktopShutdown`, and calls `app.quit()` again. Electron closes windows only after `before-quit` lets a quit through, so windows are asked to close on that final quit, after the server has stopped.

Settings refuses to unload while it holds unsaved macro or workflow edits (`beforeunload`), and Desktop answers that refusal in `will-prevent-unload` with a native **Discard Changes / Keep Editing** dialog. Keep Editing lets the refusal stand, which cancels Electron's quit. Electron gives no event for a cancelled quit, so nothing resets `isQuitting`. `isQuitting` is also set early by the running-terminals confirmation and by the last-window close path (`requestQuit`).

Boundaries crossed: none new. The terminal-session and MCP capability boundaries are protected rather than changed: the terminal authority and MCP endpoint stop only once the quit is certain. Renderers stay untrusted; Desktop learns of a refusal only from Electron's own `will-prevent-unload`, not from renderer IPC.

## Goals / Non-Goals

**Goals:**
- Unsaved Settings edits are resolved before any shutdown step runs.
- Keep Editing leaves Terminay exactly as it was before the quit, project windows and dictation included, and a later quit works.
- A hung auxiliary renderer cannot keep Terminay from quitting.

**Non-Goals:**
- Asking renderers for dirty state over IPC, or saving edits on quit.
- Changing the running-terminals quit confirmation or the graceful shutdown deadline.
- Closing the last project window when nothing is running, which closes the window directly rather than quitting through `before-quit`; Settings answers its own unload there as it always has.
- Rewording the native dialog, which still names macros.

## Decisions

1. **Close auxiliary windows first, inside `before-quit`.** A confirmed quit is prevented while Desktop closes each auxiliary window in turn and waits for it to close or refuse; only then does it call `app.quit()` again with the gate passed. Alternative: move graceful shutdown to `will-quit`, which Electron emits after all windows close — rejected, because project windows would already be closed when Settings refuses, so Keep Editing would leave Terminay with only a Settings window.
2. **`before-quit` states.** `idle` → (quit confirmed) `closing auxiliary windows`: further `before-quit` events are prevented and coalesced → on refusal back to `idle`, with quit state reset → on success `passed`: the next `before-quit` sets `isQuitting`, stops dictation, and enters `handleBeforeQuit`, whose own state lets its final quit through. The gate state is held in `main.ts`; the window closing lives in the module.
3. **Auxiliary windows are enumerated from `BrowserWindow.getAllWindows()` filtered by the `auxiliaryWindows` WeakSet, until none is left.** `auxiliaryWindowsByPresentation` also holds torn-off project windows, so it is not used. The list is read again after each pass, so an auxiliary window opened while earlier ones were closing is closed too before shutdown begins.
4. **Learn a refusal from `will-prevent-unload`.** The handler tells the gate a question is being asked *before* `showMessageBoxSync` (pausing the bound, since a nested run loop could fire timers while the dialog is open), then reports the answer. The gate ignores reports for windows it is not closing, so `Cmd+W`, reload and navigation are unaffected — except that a question already open when a quit arrives (after `Cmd+W` or a section change) decides that window for the quit: the gate waits for its answer without a bound and without asking again, and if Discard let a reload through, it then closes the window. The answer is reported in a `finally`, so a dialog that throws keeps the edits and cannot leave the gate waiting forever. Alternative: renderer IPC reporting dirty state — rejected, it widens the renderer's privileged surface.
5. **Cancel resets quit state; `isQuitting` is set only once the gate passes.** A refusal clears `isQuitConfirmed`, `endTerminalsOnQuit`, and the update restart request. The running-terminals confirmation and `requestQuit` no longer set `isQuitting`, so it is never left true and auxiliary windows closed during the gate report `window-close`.
6. **Bound every wait.** A window gets 5 seconds to close or ask; after Discard Changes it gets another 5 seconds to finish closing. Past either, it is destroyed — nothing is lost, as it held no edits or its edits were discarded. A `close()` that throws clears its bound before the quit is cancelled, so the window is not destroyed later.
7. **Testable module.** `createUnsavedEditsQuitGate` in `electron/unsavedEditsQuitGate.ts` takes structural window and timer types so `node --test` can drive it.

## Risks / Trade-offs

- [Auxiliary windows closed before a later one refuses stay closed] → Acceptable: a clean window held nothing, and one whose edits the person chose to discard was discarded on purpose (two Settings windows for two servers can both be dirty). Project windows are untouched.
- [A slow but live auxiliary renderer is destroyed after 5 s] → Only when it has not even run `beforeunload`; Settings answers in milliseconds.
