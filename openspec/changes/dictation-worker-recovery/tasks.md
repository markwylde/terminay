## 1. Reproduction

- [x] 1.1 Keep the regression for next-request recovery after the installed worker exits. Verify it fails on unchanged code with the worker exit error.

## 2. Runtime and verification

- [x] 2.1 Separate setup status from worker lifetime. Verify a successful setup still reports ready after a worker exit and the next request transcribes without setup.
- [x] 2.2 Tie startup and cleanup to the specific child process. Verify pending requests fail on exit, a timed-out startup can recover, concurrent requests wait for the same worker and share startup failure, and late events from a retired child leave its replacement running.
- [x] 2.3 Check bounded attempts by failing worker startups without an automatic retry and succeeding on a later request. Assert temporary WAV cleanup when pending work fails and keep the failed setup and stale installation cases. Run the bounded Parakeet tests and tag recovery tests with `// @covers dictation: Parakeet on-device execution`.
- [x] 2.4 Guard worker startup during explicit setup. Verify a dictation interrupted by setup fails before spawning, and setup still completes.
- [x] 2.5 Run OpenSpec validation and spec coverage, lint and typecheck.
