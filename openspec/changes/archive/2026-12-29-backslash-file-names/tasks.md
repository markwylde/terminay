## 1. Reproduce

- [x] 1.1 Add a POSIX temporary-folder regression and confirm listing, project search, folder size, and Markdown task aggregation each fail with `invalid_path` before the fix.

## 2. Fix and verify

- [x] 2.1 Share the directory-entry check across all four operations and omit backslash names before any path lookup. Verify the same regression passes and addresses paged listings and totals, search results, size bytes, Markdown tasks, scan budgets, and direct path rejection.
- [x] 2.2 Run the server-core file-service tests covering path scope, symlinks, paging, and traversal budgets. Run lint, type checking, OpenSpec validation, and spec coverage.
