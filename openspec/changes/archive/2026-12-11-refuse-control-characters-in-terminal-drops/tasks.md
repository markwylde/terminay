## 1. Reproduce

- [x] 1.1 Add regression tests to `scripts/terminal-drop-interaction.test.mjs`: a drop whose path holds C0/DEL resolves to no text, and `handleDrop`/`handleExplorerPathDrop` do not call `writePanelInput`. Verified: on unchanged code both tests fail (control bytes returned intact; raw `writePanelInput`).

## 2. Drop resolution

- [x] 2.1 Add `readTerminalDrop` (text / refused / null) and `terminalDropPathText` to `src/components/terminalDropInteraction.ts`; refuse C0/DEL in Terminay path data, trimmed portable text paths and native paths; keep `getTerminalDropText` as a text-only wrapper; make `shouldInterceptTerminalDrop` claim refused drops. Verified by the 1.1 tests and new resolver unit tests passing.
- [x] 2.2 Make `uploadTerminalDropFiles` refuse a returned server path holding a control character. Verified by a unit test in `src/components/terminalDropInteraction.test.ts`.

## 3. Insertion

- [x] 3.1 In `TerminalPanel`, route `handleDrop` and `handleExplorerPathDrop` through `pasteTerminalText`, and write a failure line for a refused drop. Verified by the 1.1 source test passing and `npx tsc --noEmit -p tsconfig.json`.

## 4. Validation

- [x] 4.1 Build workspace dependencies (`npx turbo run build --filter=@terminay/protocol...`), then run `npm run lint`, `npx tsc --noEmit -p tsconfig.json`, bounded `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types` over `scripts/terminal-drop-interaction.test.mjs`, `src/components/terminalDropInteraction.test.ts` and `scripts/spec-task-links.test.mjs`, and `openspec validate refuse-control-characters-in-terminal-drops --strict`; all pass (`openspec validate --all` also reports 18 failures in unrelated changes already on main).
- [x] 4.2 Run `npm run test:e2e` (Docker) for the terminal suite as validation; existing drop E2E still passes.
