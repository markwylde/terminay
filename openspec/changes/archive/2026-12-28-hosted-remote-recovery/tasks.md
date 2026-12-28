## 1. Reproduce

- [x] 1.1 Add `apps/terminay-server/test/hosted-pairing-recovery.test.mjs`; verify all five tests fail on unchanged code.

## 2. Signaling recovery

- [x] 2.1 Bound each attempt and record a failure class; verify with the unanswered-registration and failure-class tests.
- [x] 2.2 Drop a signaling socket silent past the deadline; verify with the dead-path test and watchdog unit tests for a late timer.
- [x] 2.3 One refresh chain and one pending retry per scope, with growing delay; verify with pairing and reconnect-host overlap tests and a stop-during-outage test.
- [x] 2.4 Keep live peers through a signaling outage; verify with a test that drops the sockets while a peer is connected.
- [x] 2.5 Wire standalone startup tolerance through `standaloneRemoteAccess.ts` and `cli.ts`; verify with unreachable, refused, and runtime-expose tests.

## 3. Peer release

- [x] 3.1 Retire a peer whose application connection ended, and give existing test fakes connections that stay up; verify with the timed-out-connection test and the server suite.

## 4. Verify

- [x] 4.1 `@covers` tags for the requirements already in `openspec/specs/`; tags for the added one go in with the spec sync at archive. Verify `node scripts/spec-coverage.mjs` passes.
- [x] 4.2 Build, server tests, lint, typecheck (server and Electron), `openspec validate --all`; verify all pass.
