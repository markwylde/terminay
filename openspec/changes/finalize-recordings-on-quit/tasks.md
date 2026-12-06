## 1. Reproduce as a failing test

- [x] 1.1 Add a quit-path test to `scripts/recording-service.test.mjs` that starts a real desktop recording, runs the real `runDesktopShutdown` with the person keeping terminals, and asserts the recording ends `interrupted` with its last chunk on disk. Verified by running the suite on the unchanged code and recording the failure (`the quit path leaves no active recording`, 1 !== 0).
- [x] 1.2 Add a test that a terminal whose exit event fires during `endAllTerminalSessions` is finalized `completed`, so a clean exit is not turned into `interrupted`. Verified by the test passing once the quit path finalizes remaining writers.

## 2. Finalize on the desktop quit path

- [x] 2.1 Add `TerminalRecordingService.shutdown()`, finalizing every active recording as `interrupted` and awaiting each cast stream's close so buffered bytes reach disk, guarded with `stream.closed` so an already-closed or errored stream neither hangs nor rejects the wait. Verified by 1.1 and 1.2 passing and the existing `recording-service` suite staying green.
- [x] 2.2 Add an optional `recordings` service to `DesktopShutdownServices` and attempt its shutdown in `runDesktopShutdown` after the `Promise.allSettled` stops and before the failure recording, so clean exits stay `completed` and a failure is recorded without hiding other steps. Verified by updated `scripts/desktop-shutdown.test.mjs` ordering tests.
- [x] 2.3 Pass the desktop `recordingService` into `runDesktopShutdown` in `electron/main.ts`. Verified by `npm run typecheck` and the shutdown tests.
- [x] 2.4 Run `npm run test:recording-service` as part of the CI smoke gate so the regression is gated. Verified by the pull request's `Build, lint, and unit tests` status reading success with the suite included.

## 3. Verify

- [x] 3.1 Run `openspec validate --all --archived`, the affected unit suites (`test:recording-service`, `test:terminals-survive-restart`), and lint/typecheck. Verified by all passing, by the change validating, and by the `--all` failures being unchanged from `origin/main`.
