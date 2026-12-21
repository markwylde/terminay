## 1. Reproduce

- [x] 1.1 Write a test that runs the real foreground observer under an inspector and replaces an observation inside its pipe read; verified by it failing with `ERR_OUT_OF_RANGE` from `Pipe.onStreamRead` on unchanged code, with the output kept for the pull request

## 2. Fix

- [x] 2.1 Add and export `runHostQuery` in server-core, which on abort rejects its caller with the reason and signals the process without destroying its pipes; verified by unit tests for success, failure with output, abort before start, abort while running, late output and listener removal
- [x] 2.2 Use it in the Desktop and server `processCwd` modules and the macOS process-table and host-statistics readers; verified by the test from 1.1 passing, the close-protection and server-core suites, and a search finding no other `execFile` call that takes a signal except the extension installer worker, which design.md leaves out
- [x] 2.3 Bound the test's samples and add it to `test:close-protection`; verified by `scripts/script-test-reachability.test.mjs`

## 3. Finish

- [x] 3.1 Sync the delta into the main spec and tag the tests; verified by `node scripts/spec-coverage.mjs` and `openspec validate --all`
- [x] 3.2 Build server-core, then run the affected tests, the root and workspace typechecks, lint and `check:boundaries`; verified by their exit codes
- [ ] 3.3 Open a pull request on `origin` and get every status to success or skipped; verified by reading the statuses back
