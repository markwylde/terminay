## 1. Viewer

- [x] 1.1 Add `packages/remote-desktop/src/ui/softKeyboard.ts` with the pure parts: edits of the field to key presses, the run of spaces and its refill, character keysyms, and the viewport dismissal rule - verified by `softKeyboard.test.ts` beside it, covering typing, emoji and non-Latin text, control characters, a correction, a deletion that takes both text and the run, Backspace in a fresh field, Enter after a correction, several lines at once, composition, turning the device and pinch zoom
- [x] 1.2 Attach the field to a layer: state reporting, `input` and `keydown`, the restart on a desktop press, the paste catcher's borrowed focus, blur on a viewport dismissal, clearing on lowering, and a detach that can run twice - verified by the E2E in 3.1
- [x] 1.3 Give `RemoteDesktopCanvas` the optional `keyboard` prop for control layers, off by default so `BotDesktopView` is unchanged, and detach in both the effect clean-up and `retire()` - verified by the E2E in 3.1 and typecheck
- [x] 1.4 Add `softKeyboard.test.ts` to `test:workspace-models` in `package.json`, beside the viewer's other tests - verified by running it

## 2. Workspace

- [x] 2.1 Carry the keyboard's state and toggle in `ServerDesktopHub`, follow `(pointer: coarse)` live, and lower the keyboard when the tab holding the viewer changes or leaves the screen or the pointer changes - verified by the E2E in 3.1
- [x] 2.2 Draw the Keyboard button in `ServerDesktopBar` with the shared `Button` inside `Dark`, given only by a tab that holds the live viewer; exclude shared buttons from the bar's button styles; keep the bar on screen at 320px - verified by cases in `scripts/server-desktop-ui.test.mjs` for its place, pressed state, and absence in view-only and dropdown bars, and by the E2E in 3.1

## 3. Verification

- [x] 3.1 Add a stand-in desktop fixture and `e2e/server-desktop-keyboard.spec.ts` with a mobile touch context: every scenario of both requirements, with a viewport dismissal simulated, and a mouse context - verified by `timeout 1800 npm run test:e2e -- e2e/server-desktop-keyboard.spec.ts e2e/server-desktop-browser.spec.ts`
- [x] 3.2 Lint, typecheck, `npm run check:ui`, `npm run test:ui-adherence`, the remote-desktop package tests and `scripts/server-desktop-ui.test.mjs` pass, with workspace dependencies built first and every `node --test` run bounded - verified by their output
- [x] 3.3 `openspec validate --all` passes with no failure and `node scripts/spec-coverage.mjs` passes. The tests name their requirement in a plain comment: `@covers` refuses a capability that has no main spec yet, and `server-desktop` gets one only when `add-server-desktop` archives - verified by their output
- [x] 3.4 Screenshots of the bar at phone width with the keyboard lowered and raised, and at desktop width with a mouse, with the system in light and in dark, attached to the pull request - verified by viewing the pull request
