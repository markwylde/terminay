## 1. Fix

- [x] 1.1 Add a test that updates a running 1.0.0 to a 2.0.0 whose activation throws (verify: it fails on unchanged code with 2.0.0 active and the host failed)
- [x] 1.2 Add `ExtensionHostManager.probe` and use it from the composition's probe (verify: the same test passes)
- [x] 1.3 Report a failed update's reason as a failed install's is reported (verify: the test sees `unavailable` with the reason)
- [x] 1.4 Keep the probe host out of restart supervision and stop it on shutdown (verify: a failed update schedules no restart; shutdown during a probe leaves no child)
- [x] 1.5 Clear quarantine when a host is started on a different slot (verify: updating and rolling back a quarantined extension leave the selected version running)

## 2. Verify

- [x] 2.1 Sync the delta into `openspec/specs/extension-platform/spec.md` (verify: the main spec carries the new bullet and scenarios, and `node scripts/spec-coverage.mjs` passes)
- [x] 2.2 Run the server-core tests, lint and `openspec validate --all` (verify: all pass)
