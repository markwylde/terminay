## 1. Viewer

- [ ] 1.1 Add `packages/remote-desktop/src/ui/softKeyboard.ts` with the pure parts: edits of the field to key presses, the run of spaces and its refill, character keysyms, and the viewport dismissal rule - verified by `softKeyboard.test.ts` beside it, covering typing, non-Latin text, a correction, held Backspace, Backspace in a fresh field, Enter after a correction, composition, and turning the device
- [ ] 1.2 Attach the field to a layer: focus and blur reporting, `input` and `keydown`, the restart on a desktop press, `focusOnClick`, and a detach that reports lowered - verified by the same test file with stand-in elements
- [ ] 1.3 Give `RemoteDesktopCanvas` the field for control layers, a handle to raise and lower it, and its report; return focus to it after a paste shortcut; detach it in the effect clean-up - verified by the E2E in 3.1

## 2. Workspace

- [ ] 2.1 Carry the keyboard's state and toggle in `ServerDesktopHub`, and lower it when the tab in use changes - verified by the E2E in 3.1
- [ ] 2.2 Draw the Keyboard button in `ServerDesktopBar` with the shared `Button`, given only by a tab that holds the live viewer on a touch device - verified by cases in `scripts/server-desktop-ui.test.mjs` for its place, pressed state, and absence in view-only, disconnected and dropdown bars

## 3. Verification

- [ ] 3.1 Add a stand-in desktop fixture and `e2e/server-desktop-keyboard.spec.ts`, in a touch context at phone width: every scenario of the requirement, and no button in a mouse context - verified by `timeout 1800 npm run test:e2e -- e2e/server-desktop-keyboard.spec.ts e2e/server-desktop-browser.spec.ts`
- [ ] 3.2 Lint, typecheck, `npm run check:ui`, the remote-desktop package tests and `scripts/server-desktop-ui.test.mjs` pass, with workspace dependencies built first and every `node --test` run bounded - verified by their output
- [ ] 3.3 `openspec validate desktop-keyboard-on-touch` passes, `openspec validate --all` reports nothing that `main` does not, and `node scripts/spec-coverage.mjs` passes - verified by their output
- [ ] 3.4 Screenshots of the bar at phone width with the keyboard lowered and raised, and at desktop width with a mouse, with the system in light and in dark, attached to the pull request - verified by viewing the pull request
