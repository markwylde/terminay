## 1. Final quit

- [x] 1.1 Retain the failing BaseUpdater regression for #1483. Verify it passes and an ordinary quit event cannot retry installation.
- [x] 1.2 Bound the final update handoff with an unreferenced timer and wire Electron's quit acknowledgement. Verify thrown errors, timeout, repeated quit, and successful quit with deterministic timer tests. Check main-process wiring.

## 2. macOS readiness

- [x] 2.1 Wire Electron's native updater and gate restart readiness on native completion. Verify readiness, rejection, repeated checks of a rejected payload, and preservation of an earlier ready release on ordinary download failure.
- [x] 2.2 Gate Install latest on native readiness. Verify the native success and rejected downgrade paths without restarting or advertising the latter as an available update.

## 3. Verification

- [x] 3.1 Tag regression tests with the corresponding requirement titles and sync the delta into the main spec while keeping the change active.
- [x] 3.2 Run updater and graceful shutdown tests with `node --test --test-force-exit --test-timeout=120000`, plus lint, typecheck, `openspec validate --all`, and spec coverage.
