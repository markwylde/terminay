## 1. Reproduce

- [x] 1.1 Add queue tests in `scripts/terminal-panel-input-queue.test.mjs` driving a real `TerminayClient` command path: a 55 KB paste through `enqueuePaste`, a 55 KB input through `enqueue`, and a 70 KB unflagged input through `enqueue`; verified by running them on unchanged code and recording that they fail with `header exceeds limit` and overflow

## 2. Queue

- [x] 2.1 Send pastes above `MAX_PANEL_PASTE_CHUNK_BYTES` through the chunked paste item in `enqueuePaste`; verified by the 55 KB paste test passing
- [x] 2.2 In `enqueue`, deliver a string above one chunk as a chunked `input` item (no progress, no render-frame yield, not cancelled by Stop, charged to the retained clipboard capacity with the pre-encode guard); verified by the 55 KB and 70 KB input tests, a surrogate-pair boundary test and a Stop-does-not-cancel-input test passing
- [x] 2.3 In `enqueue`, check an oversized `Uint8Array` whole against the keyboard bound, then split it; verified by a binary split test and a binary refusal test
- [x] 2.4 Update the existing tests that overflow the keyboard bound with one large string to the new contract (several smaller inputs, or the retained clipboard bound), and keep `scripts/terminal-authority-boundary.test.mjs` passing; verified by `npm run test:terminal-panel-context` and that test file

## 3. Panel

- [x] 3.1 Add `browserPasteText(event, canUseDesktopClipboard)` to `src/components/terminalPasteInteraction.ts` with unit tests (text, image-only, empty, Desktop) in `scripts/terminal-paste-interaction.test.mjs`; verified by `npm run test:terminal-paste`
- [x] 3.2 In `TerminalPanel.handleNativeTerminalPaste`, claim browser text pastes (`preventDefault`, `stopPropagation`, announce input) and send them through `pasteTerminalText`; flag text above one chunk from xterm's `onData` as a paste (other panel sources keep the queue's silent path); verified by `npx tsc --noEmit -p tsconfig.json` (no error in touched files), `scripts/terminal-drop-interaction.test.mjs` and the E2E test in 4.1

- [x] 3.3 Close a bracketed paste that Stop interrupts after it started sending; verified by the bracketed-paste Stop tests in `scripts/terminal-panel-input-queue.test.mjs`

## 4. Verification

- [x] 4.1 Add an E2E test pasting 55 KB through the Desktop paste shortcut, reaching the shell exactly once with the terminal still attached; verified by `npm run test:e2e -- e2e/terminal.spec.ts -g "encoded frame limit"`. The browser native-paste route has no E2E fixture (Electron always takes the Desktop route), so it is verified by the `browserPasteText` unit tests and the 70 KB queue test
- [x] 4.2 Tag every new test with `// @covers terminal-workspace: ...`, and run `openspec validate large-paste-chunking`, `openspec validate --specs` and `node scripts/spec-coverage.mjs`; verified by no failure
- [x] 4.3 Run `npm run lint` and the root typecheck; verified by no failure
