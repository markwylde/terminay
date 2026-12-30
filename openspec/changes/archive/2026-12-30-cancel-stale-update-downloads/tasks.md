## 1. Reproduce the failure

- [x] 1.1 Run regression tests against the unchanged updater and record the missing Stable download and stuck Install latest version in the PR.

## 2. Fix and verify Desktop update handling

- [x] 2.1 Cancel and drain stale transfers, serialize feed checks by channel generation, and clear Install latest progress on channel change or version mismatch. Verify with the updater regression tests.
- [x] 2.2 Verify a late stale completion cannot become ready or install on quit, a rapid switch cannot reuse an obsolete operation, and native preparation cannot restart for an abandoned request. Cover delayed metadata and preserve an already-ready update when there is no competing transfer.
- [x] 2.3 Sync the requirement and test tags. Run the updater test file, lint, typecheck, OpenSpec validation, and spec coverage.
