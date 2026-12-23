## 1. Reproduce

- [x] 1.1 Add `scripts/reconnect-keeps-file-draft-harness.tsx` and `scripts/reconnect-keeps-file-draft.test.mjs`: the real `FilePanel` over replaceable file clients. Verified: all cases fail on unchanged code with the disk text in the editor.

## 2. Keep the draft

- [x] 2.1 `FilePanel`: record the disk state the draft rests on and save against it; never read over a dirty draft; raise the conflict when the disk moved. Verified by the reconnect cases.
- [x] 2.2 Add `src/services/fileViewer/retainedDrafts.ts`; retain on unmount, restore on mount. Verified by the remount cases and `retainedDrafts.test.ts`.
- [x] 2.3 `FilePanelSaveRegistry`, `App`: a close drops the retained draft; a mounted folder workspace reopens its own retained tabs. Verified by the discard case and `npx tsc`.

## 3. Wire up and check

- [x] 3.1 Add the new test to `test:scripts:browser` and sync the requirement into `openspec/specs/file-viewer/spec.md`. Verified by `scripts/script-test-reachability.test.mjs` and `node scripts/spec-coverage.mjs`.
- [x] 3.2 Run `npm run lint`, `npx tsc --noEmit -p tsconfig.json`, `npm run check:ui`, `npm run check:boundaries`, `openspec validate --all`. Verified when all pass.
- [x] 3.3 Run `npm run test:workspace-models`, `npm run test:documentation`, `npm run test:scripts`, `npm run test:scripts:browser`. Verified when all pass.
