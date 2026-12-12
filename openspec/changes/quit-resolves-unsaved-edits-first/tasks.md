## 1. Reproduce

- [x] 1.1 Add an E2E test to `e2e/macros.spec.ts`: with an unsaved macro in Settings, quit, answer Keep Editing, then expect Settings to still hold the edit, the macro to save, and the project window to stay open. Verified by `npm run test:e2e -- e2e/macros.spec.ts -g "Keep Editing on quit"` failing on unchanged code.
- [x] 1.2 Add `scripts/unsaved-edits-quit-gate.test.mjs` covering: no windows; all windows close; an already-closed window; first refusal stops and leaves later windows alone; Discard then close; a question pauses the bound however long it takes; an unanswered window is destroyed at 5 s; a window still closing 5 s after Discard is destroyed; answers outside a quit or for another window are ignored; a second pass after a refusal works on the same window; a question already open when the quit arrives decides it unbounded; Discard on an earlier reload question still closes the window; a throwing `close()` leaves no bound behind. Verified by it failing on unchanged code (module missing) and passing after 2.1.

## 2. Fix

- [x] 2.1 Add `createUnsavedEditsQuitGate` in `electron/unsavedEditsQuitGate.ts`. Verified by `scripts/unsaved-edits-quit-gate.test.mjs` passing.
- [x] 2.2 In `electron/main.ts`: run the gate on a confirmed quit, coalescing repeat quits; set `isQuitting` and stop dictation only once it passes; stop setting `isQuitting` in the running-terminals confirmation and `requestQuit`; tell the gate before and after the Settings `will-prevent-unload` dialog; on refusal reset `isQuitConfirmed`, `endTerminalsOnQuit` and the update restart; report the answer in a `finally`; re-read auxiliary windows until none is left. Verified by the 1.1 E2E passing, and by `scripts/task9-graceful-shutdown.test.mjs` pinning that the gate runs before `handleBeforeQuit` and `isQuitting`.
- [x] 2.3 Extend the 1.1 E2E: after Keep Editing, edit again, quit choosing Discard Changes, and expect the question on the app's stderr and Terminay to exit. Verified by it passing via `npm run test:e2e`.
- [x] 2.4 Add the new unit test to `npm run test:terminals-survive-restart`. Verified by that script passing.

## 3. Check

- [x] 3.1 `npm run lint` and `npx tsc --noEmit` report no errors. Verified by their exit status.
- [x] 3.2 `npm run test:terminals-survive-restart`, `npm run test:close-protection`, and `node --test --test-force-exit --test-timeout=120000 scripts/task20-desktop-security-audit.test.mjs scripts/task9-renderer-detach-lifecycle.test.mjs` pass. Verified by their exit status.
- [x] 3.3 `npm run test:e2e -- e2e/macros.spec.ts` passes in Docker. Verified by its summary.
- [x] 3.4 `openspec validate --all` reports the change valid with no warnings. Verified by its output.
