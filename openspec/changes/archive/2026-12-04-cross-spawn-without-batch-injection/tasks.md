## 1. Reproduce

- [x] 1.1 Add `scripts/cross-spawn-floor.test.mjs`, which fails when any `node_modules/cross-spawn` entry in `package-lock.json` resolves below 7.1.0; verified by running it with bounded `node --test` on unchanged code and seeing it fail naming `node_modules/cross-spawn` at 7.0.6.
- [x] 1.2 Add the test to `test:release-evidence` in `package.json`; verified by the script listing it beside `scripts/task20-supply-chain-audit.test.mjs`.

## 2. Fix

- [x] 2.1 Run `npm update cross-spawn` so the lockfile resolves `cross-spawn` 7.1.2; verified by `git diff package-lock.json` touching only the `node_modules/cross-spawn` entry (if it touches more, revert and use `npm install cross-spawn@7.1.2 --package-lock-only`, then drop it from the root `package.json`) and `npm ls cross-spawn` showing 7.1.2 for every dependent.
- [x] 2.2 Re-run the test from 1.1; verified by it passing, and by a manual, networked `npm audit` no longer listing `cross-spawn`.

## 3. Verify

- [x] 3.1 Run `apps/terminay-server/test/connected-servers.test.mjs` through the server workspace's test script and `scripts/cross-spawn-floor.test.mjs` plus `scripts/task20-supply-chain-audit.test.mjs` (bounded `node --test`); verified by every test passing.
- [x] 3.2 Run lint and the workspace typecheck; verified by both exiting 0.
- [x] 3.3 Run `openspec validate --all`; verified by no errors.
