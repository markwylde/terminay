## 1. Establish the regression

- [x] 1.1 Drive `terminal.create` with recording enabled through the framed workspace client. Run the bounded test on unchanged code and verify that replay after the workspace's follow-up start and stop contains only the second payload.

## 2. Start recording during workspace terminal creation

- [x] 2.1 Apply the owning server's policy before the PTY factory runs and rerun the same regression. Verify both payloads in order, one cast, and its initial dimensions.
- [x] 2.2 Test the production resolved launch with early exit, setting changes, failed spawn, recorder failure, and rejected creation. Verify recording metadata comes from the workspace project and terminal. Exercise the existing host and automation suites.
- [x] 2.3 Project recording lifecycle through the canonical workspace panel. Test a fresh or second client reading the same panel state and verify server-controlled fields cannot be set by a client. Gate the automatic renderer start in both paths on capability negotiation.

## 3. Verify the change

- [x] 3.1 Build affected workspace dependencies, run bounded Node tests, lint and typecheck, validate with `openspec validate --all`, and run `node scripts/spec-coverage.mjs` after updating the defaults coverage gap. The recording indicator keeps its existing presentation.
