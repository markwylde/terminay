## 1. Reproduce

- [x] 1.1 Reproduce the abort on unchanged code in the E2E image. Verified: 9 of 20 with a minimal Electron app and 2 of 132 with the real Desktop when the shell ends just after Node's `exit`, each printing `terminate called after throwing an instance of 'Napi::Error'`.
- [x] 1.2 Make the quit test in `e2e/canonical-runtime-convergence.spec.ts` list Desktop's terminal processes from `/proc` in a Node `exit` listener and assert there are none. Tag it `// @covers settings-shortcuts-and-desktop-integration: Quitting waits for the terminal processes Desktop runs`. Verified by it failing through `npm run test:e2e` without the fix.

## 2. Fix

- [x] 2.1 Add `endAll` to the factory from `createNodePtyFactory`. Verified by `packages/server-core/test/node-pty-adapter.test.mjs`, tagged for `The wait for terminal processes is bounded`: a process that ends on the hang-up (timers cleared), one that needs the kill, one that never ends, two where only one needs the kill, one already disposed, nothing running, an exit inside `kill`, a `kill` that throws, and Windows, where a console is closed once and never signalled.
- [x] 2.2 End every process at the end of `ServerTerminalAuthority.shutdown`, also after a failure. Verified by `scripts/server-terminal-authority-quit.test.mjs` with real shells that ignore SIGTERM: an open terminal, one closed just before, and a composition whose shutdown fails. Existing `e2e/terminals-survive-restart.spec.ts` covers held terminals.
- [x] 2.3 Add that test to the `package.json` script that runs `server-terminal-authority-release.test.mjs`. Verified by `scripts/script-test-reachability.test.mjs` and `npm run check:test-build-order`.

## 3. Prove and sync

- [x] 3.1 Run 1.1's cases and 1.2's test again with the fix. Verified: the quit test failed 80 of 80 before, because a terminal process was left, and passed 120 of 120 after; the aimed teardown case found no process left in 48 of 48.
- [x] 3.2 Sync the delta into `openspec/specs/`. Verified: `openspec validate --all` and `node scripts/spec-coverage.mjs` exit 0.
- [x] 3.3 Build `@terminay/server-core...`, then run lint, typecheck, the server-core tests, and the shutdown and terminal authority scripts with `--test-force-exit --test-timeout=120000`. Verified: all exit 0.
