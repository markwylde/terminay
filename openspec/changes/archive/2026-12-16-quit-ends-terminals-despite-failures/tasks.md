## 1. Reproduce

- [x] 1.1 Move the desktop shutdown closure from `electron/main.ts` into `runDesktopShutdown` in `electron/desktopShutdown.ts` without changing its behaviour, and point the shutdown check in `scripts/app-quit-plan.test.mjs` at it. Verified by `npm run typecheck` and that test file passing.
- [x] 1.2 Add `scripts/desktop-shutdown.test.mjs` covering end, keep, an end rejection, a `forgetSaved` throw, and a failing stop. Verified by running it on the unchanged logic and seeing the failure cases fail because the later steps never run.
- [x] 1.3 Add `packages/server-core/test/end-all-terminal-sessions.test.mjs`, where the terminal service fails to end. Verified by running it on the unchanged code and seeing the holder detached rather than ended.

## 2. Fix

- [x] 2.1 Make `endAllTerminalSessions` in `packages/server-core/src/composition.ts` attempt every step and raise the collected failures afterwards. Verified by `end-all-terminal-sessions.test.mjs` passing after `npx turbo run build --filter=@terminay/server-core`.
- [x] 2.2 Make `runDesktopShutdown` guard each step, settle every stop with `Promise.allSettled`, record each failure, and rethrow the first. Verified by `scripts/desktop-shutdown.test.mjs` passing.
- [x] 2.3 Add `scripts/desktop-shutdown.test.mjs` to `npm run test:terminals-survive-restart`. Verified by that script passing.

## 3. Check

- [x] 3.1 `npm run lint`, `npm run typecheck`, `npm run test:terminals-survive-restart`, the `@terminay/server-core` tests, and `openspec validate --all` pass.
