## Why

Pull-request CI failed at random in "Workspace tests" (issue #905): the same commit passed on one run and failed on the next with `ERR_MODULE_NOT_FOUND` for `@terminay/server-core/dist/index.js`, so authors re-ran CI and could not trust a red run. The cause was a client-core test (`packages/client-core/test/recordings.test.mjs`, since moved to server-core) that imported `@terminay/server-core`, which client-core does not declare, so turbo ran `@terminay/client-core#test:ci` without waiting for `@terminay/server-core#build`. Whether the test found `dist/` depended on scheduling.

The missing edge was added in #904. Nothing stops the mistake coming back: any test that imports a workspace package's build output its test task does not wait for is a flake waiting for the wrong schedule. A scan of `main` already finds one more: `apps/terminay-desktop/test/server-bundle-host.test.mjs` imports `@terminay/web`, and `@terminay/desktop#test:ci` never waits for `@terminay/web#build`.

## What Changes

- A new check, `npm run check:test-build-order`, reads the turbo task graph for `test:ci` and the test files of every workspace package that has a `test:ci` script, plus the source files those tests reach through their imports (helpers in any package or at the repository root). It fails when an import lands in a workspace package's build output (its own or another's, by package name or by relative path) and the importing package's `test:ci` does not wait, directly or transitively, for the task that produces it. Each failure names the file with the import, the import, the test task and the missing task.
- `npm run test:workspaces` runs the check first, so it gates the "Workspace tests" job and `npm run test:ci` before any workspace test starts, and needs no build.
- `turbo.json` gains `@terminay/web#build` in `@terminay/desktop#test:ci`'s `dependsOn`, fixing the race the check finds on `main`.
- The fix from #904 is already on `main` and is not redone.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci`: adds "Workspace tests wait for the builds they import" (a test task waits for every build output its tests import) and "Workspace tests check their build order first" (the check runs before any workspace test and fails on a missing wait).

## Impact

- `scripts/check-test-build-order.mjs` (new) and `scripts/test-build-order.test.mjs` (new).
- `package.json`: `check:test-build-order`; `test:workspaces` runs it before `turbo run test:ci`; the unit test joins `test:boundaries`.
- `scripts/e2e-container-contract.test.mjs`: its pin on the `test:workspaces` command includes the check.
- `turbo.json`: `@terminay/desktop#test:ci` depends on `@terminay/web#build`.
- The CI workflow file is unchanged; the "Workspace tests" job already runs `npm run test:workspaces`.
- No product, protocol, host or security boundary changes.
