## 1. Reproduce the failure

- [x] 1.1 Run the real-worktree file-adapter regression against unchanged code. Verify that Git lists the file as modified and that the file diff returns `hasDiff: false`.

## 2. Fix the diff path

- [x] 2.1 Use the selected worktree root for the linked-folder selector. Rerun the regression and verify it returns the expected hunk against a distinct linked-worktree HEAD. Check that the two path bases select different files when both selectors exist.
- [x] 2.2 Verify that lexical traversal and escaping symlinks are rejected in the folder and Git layers. Exercise a linked-folder diff for a subfolder project through a started standalone server.

## 3. Validate the change

- [x] 3.1 Run lint, type checking, the affected Git and file test suites, OpenSpec validation, and the spec coverage check.
