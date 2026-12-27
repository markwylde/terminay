## 1. Reproduce

- [x] 1.1 Add an E2E test that opens two terminals and a file, swaps the
  terminals by dragging and reloads, checking the Folders list and the tab
  bar; verify it fails on unchanged code because the old order remains. Tagged `// @covers
  workspace-and-project-tabs: Panel order is canonical`.

## 2. Fix

- [x] 2.1 Drop ids the folder's server panel list does not hold before comparing
  and sending in `commitServerPanelOrder`; verify the Folders list assertion of
  1.1 passes.
- [x] 2.2 Adopt the snapshot's terminals in their folder's panel order; verify
  the whole test from 1.1 passes.
- [x] 2.3 Send nothing when the dropped tab is not a canonical panel, deciding in
  `droppedPanelOrder`; verify with `scripts/dropped-panel-order.test.mjs`.

## 3. Verify

- [x] 3.1 Verify with `npx tsc --noEmit`, `npm run lint`,
  `node scripts/spec-coverage.mjs`, `openspec validate --all` and the existing
  terminal tab reorder E2E test.
