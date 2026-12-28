## 1. Reproduce

- [x] 1.1 Add `scripts/settings-dropped-server-writes-harness.tsx` and its test: the real workspace and Settings over two fake servers. Verified: fails on unchanged code with `settings.reset` sent to the other server.

## 2. Fix

- [x] 2.1 `ConnectedWebRendererWorkspace`: build the Settings window's clients from the shown server's connection, or from a refusing client. Verified by the test recording no request to the other server after the drop.
- [x] 2.2 `SettingsWindow`: offer no reset on an unavailable or connecting page, and read a device change back from the device. Verified by the test.
- [x] 2.3 Extend the test: change and reset a device setting while the server is away, then bring it back and reset it. Verified by the page showing the device values, and the reset reaching the returned server only.

- [x] 2.4 Follow the active tab only when Settings opens; write a server only what was read from it. Verified by the two tests for those scenarios.

## 3. Wire up and check

- [x] 3.1 Add the test to `test:scripts:browser`. Verified by `scripts/script-test-reachability.test.mjs`.
- [x] 3.2 Sync the requirement into the main spec. Verified by `openspec validate --all` and reading the main spec.
- [x] 3.3 Run lint, `tsc --noEmit`, `check:ui`, `check:boundaries`, `spec-coverage`, and the Settings test scripts, bounded. Verified when all pass.
