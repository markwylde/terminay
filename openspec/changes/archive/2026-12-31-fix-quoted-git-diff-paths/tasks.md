## 1. Reproduce and fix

- [x] 1.1 Run the real-Git regression against the unchanged service and record the filename assertion failures and passing plain-path control.
- [x] 1.2 Decode complete patch header fields and extended rename and copy paths. Verify the regression passes and the parsed hunk still contains the expected addition.
- [x] 1.3 With real Git, verify mixed quoting in both rename directions, both-quoted renames, copies, quoted additions and deletions, a trailing backslash, and an unquoted filename containing the old delimiter.

## 2. Verify

- [x] 2.1 Run lint, the server-core typecheck, Git service tests and OpenSpec validation. Run the requirement coverage check for the regression tagged `@covers git-worktrees-and-quick-push: Identity-bound read-only Git queries`.
