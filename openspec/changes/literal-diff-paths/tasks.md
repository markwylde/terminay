## 1. Reproduction

- [x] 1.1 Test the unchanged and edited bracketed file against a real Git repository through the file Git adapter. Verify both tests fail with neighbor hunks on the original implementation.

## 2. Implementation

- [x] 2.1 Enable literal matching for a resolved single-file selector, including when the server inherits Git glob pathspec mode. Re-run the same adapter tests and the Git service tests to verify file, linked-worktree and worktree-wide Diff behavior.
- [x] 2.2 Exercise both Diff states in the Docker E2E suite and capture screenshots for the pull request.
- [x] 2.3 Run lint, TypeScript checks, OpenSpec validation and spec coverage. Verify the new adapter and browser tests carry the `Server-generated diff contract` coverage tag.
