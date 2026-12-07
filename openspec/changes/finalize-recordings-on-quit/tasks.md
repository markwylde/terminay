## 1. Reproduce as a failing test

- [x] 1.1 Add a quit-path test to `scripts/recording-service.test.mjs` that starts a real desktop recording with a complete chunk and a partial UTF-8 character (held only in the decoder), runs the real `runDesktopShutdown` with the person keeping terminals, and asserts the recording ends `interrupted` with both the chunk and the decoder tail on disk. Verified by running the suite on the unchanged code and recording the failure (`'recording' !== 'interrupted'`, 13 pass / 1 fail).
- [x] 1.2 Add tests for a clean exit (`completed`), a quit that ends terminals (`interrupted`, exit 143), and the exit-reason mapping itself. Verified by the tests passing.

## 2. Finalize on the desktop quit path

- [x] 2.1 Add `TerminalRecordingService.shutdown()`, finalizing every active recording as `interrupted` and awaiting each cast stream's close so buffered bytes reach disk. Guard with `stream.closed` so an already-closed or errored stream neither hangs nor rejects the wait, and catch each `finalize` so one failure cannot leave the rest active. Verified by 1.1 and 1.2 passing and the existing `recording-service` suite staying green.
- [x] 2.2 Map the terminal exit reason to the recording state with a shared `recordingLifecycleForExitReason` (`shutdown`/`interrupted` → `interrupted`, otherwise `completed`), used at both exit boundaries: the server-owned recorder in `packages/server-core/src/composition.ts` and the desktop recorder in `electron/main.ts`. Verified by the mapping test and the server-core recording and composition suites staying green.
- [x] 2.3 Add an optional `recordings` service to `DesktopShutdownServices` and attempt its shutdown in `runDesktopShutdown` after the `Promise.allSettled` stops and before the failure recording, so clean exits stay `completed` and a failure is recorded without hiding other steps. Verified by updated `scripts/desktop-shutdown.test.mjs` ordering tests.
- [x] 2.4 Pass the desktop `recordingService` into `runDesktopShutdown` in `electron/main.ts`. Verified by `npx tsc --noEmit` and the shutdown tests.
- [x] 2.5 Run `npm run test:recording-service` as part of the CI smoke gate so the regression is gated. Verified by the pull request's `Build, lint, and unit tests` status reading success with the suite included.

## 3. Verify

- [x] 3.1 Run `openspec validate --all --archived`, the affected unit suites (`test:recording-service`, `test:terminals-survive-restart`, the server-core recording/composition tests), and lint/typecheck. Verified by all passing, by the change validating, and by the `--all` failures being unchanged from `origin/main`.
