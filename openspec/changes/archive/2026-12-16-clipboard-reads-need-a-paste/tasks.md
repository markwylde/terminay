## 1. Reproduce

- [x] 1.1 Add `e2e/clipboard-read-gesture.spec.ts` asserting a page script's `readTerminalClipboard` and `readTerminalClipboardForUpload` are refused without a paste; run it with `npm run test:e2e -- e2e/clipboard-read-gesture.spec.ts` on unchanged code and record that it fails by returning the clipboard secret.

## 2. Gesture and grant logic

- [x] 2.1 Add `electron/clipboardReadGesture.ts`: per-platform paste-shortcut matcher, context-menu (right click / macOS Control-click, then left click) tracker and one-shot two-second grant, with no Electron import. Verified by `electron/clipboardReadGesture.test.ts` under bounded `node --test`.
- [x] 2.2 Add that test file to an existing `node --test` script that CI runs. Verified by the script listing it and passing.

## 3. Host enforcement

- [x] 3.1 In `electron/serverUiHost.ts`, arm the binding's grant from `before-input-event` and `before-mouse-event`, clear it on blur, navigation, render-process loss and release, and export a function that arms the grant for a given `WebContents`. Verified by the E2E refusal test passing and paste tests still passing.
- [x] 3.2 Make the text and upload read channels require a focused window and consume the grant, refusing with a fixed message otherwise. Verified by the E2E refusal test.
- [x] 3.3 Replace Edit › Paste's `role: 'paste'` in `electron/main.ts` with a click that arms the focused contents' grant and pastes (`paste:` to the first responder on macOS, `webContents.paste()` elsewhere). Verified by an E2E that chooses the menu item on Linux and pastes.

- [x] 3.4 Bind the copied-files token to the document whose permitted upload read received it, and forget it when that document is replaced or released. Verified by typecheck and the E2E specs; the reader's own token check is unchanged.

## 4. Tests that used the bridge

- [x] 4.1 Change `hostRoundTrip` in `e2e/terminal.spec.ts` to await a refused read, read the clipboard from the main process in the macOS Cmd+V test, and press paste shortcuts with `webContents.sendInputEvent` (new `e2e/support/system-input.ts`) so the host sees them. Verified by `npm run test:e2e -- e2e/terminal.spec.ts` passing.
- [x] 4.2 Extend `e2e/clipboard-read-gesture.spec.ts`: Ctrl+Shift+V, Shift+Insert, Edit menu Paste and context-menu Paste (a real right click) still paste; a second read after one paste is refused; a non-paste key grants nothing. Verified by `npm run test:e2e -- e2e/clipboard-read-gesture.spec.ts` passing.

## 5. Checks

- [x] 5.1 `npm run lint`, `npm run typecheck` (or the repo's equivalents) and `openspec validate --all` pass.
