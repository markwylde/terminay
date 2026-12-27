## 1. Reproduce

- [x] 1.1 Add a component test that edits the prompt of a paused trigger and
  presses Resume; verify it fails on unchanged code because the editor closes. Tagged `// @covers bot-triggers: Needs you is shown on
  the trigger`.
- [x] 1.2 The fake server clears a resumed blocker; the existing Needs you
  test opens the sheet of a trigger still waiting. Verify both tests pass, and
  that the new one asserts the sheet is visible.

## 2. Fix

- [x] 2.1 Give the editor its own `onResumed` callback that re-reads the
  triggers; verify the test from 1.1 passes.

## 3. Verify

- [x] 3.1 Verify with `npx tsc --noEmit`, `npm run lint`, `npm run check:ui`,
  `npm run test:bots-ui`, `node
  scripts/spec-coverage.mjs` and `openspec validate --all`.
