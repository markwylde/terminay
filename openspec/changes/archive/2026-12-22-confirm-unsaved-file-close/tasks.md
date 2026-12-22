## 1. Reproduce

- [x] 1.1 E2E that closes a dirty Text tab; verified by failing on unchanged code

## 2. Implement

- [x] 2.1 Second answer in the shared confirmation, with a kitchen sink entry; verified by the design-system tests
- [x] 2.2 `isDirty` on the file panel's close registration and the question in `requestClosePanel`; verified by the E2E
- [x] 2.3 The question on project close and folder delete; verified by the E2E and the folder delete unit tests
- [x] 2.4 Sync the delta specs into `openspec/specs/`; verified by `node scripts/spec-coverage.mjs`

## 3. Verify

- [x] 3.1 E2E for Save, Discard, save failure, ⌘W and project close, with `@covers` tags; verified by `npm run test:e2e` and `node scripts/spec-coverage.mjs`
- [x] 3.2 Light and dark screenshots of the question; verified by looking at them
- [x] 3.3 `openspec validate --all`, typecheck, lint, `npm run check:ui` and the affected Node tests; verified by each exiting 0
