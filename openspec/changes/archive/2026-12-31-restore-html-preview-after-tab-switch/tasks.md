## 1. Restore the HTML preview

- [x] 1.1 Add the Desktop regression for a read-only HTML preview in a linked worktree. Verify on unchanged product code with Docker E2E. The page renders on initial open and direct return from another worktree, then the heading is missing on return from the terminal tab in the same worktree. The run reports one failed test.
- [x] 1.2 Initialize the preview document when the iframe's current proxy announces readiness. Verify the retained Desktop regression passes on repeated returns without switching Preview modes.
- [x] 1.3 Extend the browser HTML preview journey to switch to another file tab and back. Verify the recovered preview displays the unsaved draft and its relative stylesheet, runs inside an opaque-origin frame, and still blocks access to the workspace. Run the existing browser checks for blocked navigation in the same suite.

## 2. Check the product contract

- [x] 2.1 Validate the change and the regression's coverage tag against the file-viewer requirement. Verify with `openspec validate --all` and `node scripts/spec-coverage.mjs`.
