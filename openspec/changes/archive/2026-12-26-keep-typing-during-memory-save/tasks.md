## 1. Reproduce

- [x] 1.1 Let the bots-ui harness hold `writeMemory` and add a test that saves, types more, releases the write and asserts the typed text is kept and unsaved. Verified: it fails on unchanged code because the field reads the sent text.

## 2. Fix

- [x] 2.1 Keep later typing when a save answers. Verified: the test from 1.1 passes.
- [x] 2.2 Tag the test `// @covers terminay-bots: Saving a memory keeps later typing`, and assert that saving again writes the whole text. Verified: `node scripts/spec-coverage.mjs` passes.

## 3. Check

- [x] 3.1 Run the other Memories tests in `scripts/bots-ui.test.mjs`. Verified: all pass.
- [x] 3.2 Typecheck, lint the changed files and run `npm run check:ui` and `openspec validate --all`. Verified: no errors.
