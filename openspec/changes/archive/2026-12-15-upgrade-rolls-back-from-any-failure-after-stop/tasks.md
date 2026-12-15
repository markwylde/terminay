## 1. Reproduce

- [x] 1.1 Add `a failure between the stop and the start rolls back and starts the version that worked` to `apps/terminay-cli/test/commands.test.mjs`, tagged `// @covers daemon-cli: Rollback after the unit is stopped`, failing `daemon-reload` after the stop. Verified by building (`npm run build --workspace terminay`) and running it with `node --test --test-force-exit --test-timeout=120000` on unchanged code, and seeing it fail with `current` left on the new release.

## 2. Rollback between the stop and the start

- [x] 2.1 In `upgrade.ts`, run `activate`, the unit rewrite and reload, host setup and start in a `try` after the stop, and route a throw, a failed start, and an unusable server through one rollback routine (design decisions 1, 2). Verified by 1.1 passing.
- [x] 2.2 Write the unit atomically (temporary file and rename) and restore it only after the forward rename; do not start the previous release when the restore write fails or the restore reload fails after a forward reload was attempted (decisions 3, 4). Tagged `// @covers daemon-cli: Rollback never starts the previous version under the new unit`; verified by tests that block the restore write, fail every reload after the stop, and block the switch back, and assert the service is not started and the run is `failed`.
- [x] 2.3 Start the previous release when `activate(previous)` throws but `current` still names it (decision 5). Verified by a test that makes the switch fail after the stop and asserts the previous version is started and the run is `rolled-back`.
- [x] 2.4 Record a reason naming the failed step without raw error text (decision 6). Verified by 1.1 asserting the reason names the reload and does not contain the injected error text, and that `outcome.from`/`outcome.to` name both versions.
- [x] 2.5 Keep the readiness-failure wording and behaviour. Verified by `an upgrade that never becomes ready rolls back to the version that worked` and `a rollback records the attempted version, the restored one, and the reason` still passing.

## 3. Spec sync and checks

- [x] 3.1 Sync the delta into `openspec/specs/daemon-cli/spec.md`. Verified by `node scripts/spec-coverage.mjs` resolving the new `@covers` tags.
- [x] 3.2 `npm run lint`, `npm run typecheck --workspace terminay`, and `npm test --workspace terminay` (build plus bounded `node --test`) pass. Verified by their output.
- [x] 3.3 `node scripts/spec-coverage.mjs` passes, `openspec validate upgrade-rolls-back-from-any-failure-after-stop --strict` passes, and `openspec validate --all` reports no failure in this change or in `daemon-cli` (its other failures are in unrelated changes and fail on main too). Verified by their output.
