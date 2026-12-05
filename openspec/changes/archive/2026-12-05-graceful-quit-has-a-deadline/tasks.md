## 1. Reproduce

- [x] 1.1 Add tests to `scripts/task9-graceful-shutdown.test.mjs` for a never-settling shutdown (quit at the deadline, later quit not cancelled, late settlement does not quit twice). Verify: on unchanged code they fail with "still waiting" and a later quit prevented (recorded in the PR under Reproduction).

## 2. Implement

- [x] 2.1 Add `deadlineMs` (default exported `GRACEFUL_QUIT_DEADLINE_MS = 15_000`), `onDeadline` and injectable `timers` options to `createGracefulQuitHandler`; race the shutdown against an unref'd timer; finish once, clear the timer, report the overrun and any late failure through `onShutdownError`; update the doc comment. Verify: the tests from 1.1 pass and the existing three still pass.
- [x] 2.2 Add tests: the timer is cleared when shutdown settles in time; a late rejection is still reported; `onDeadline` runs before the final quit and a throwing hook still quits; the default is 15 000 ms; a throwing final quit is reported. Verify: they pass.
- [x] 2.3 Add `abandonDesktopShutdown` to `electron/desktopShutdown.ts` (stops persisting and forgets saved MCP capabilities only when ending terminals) with tests in the existing desktop-shutdown test file. Verify: tests pass.
- [x] 2.4 Wire `onDeadline: () => abandonDesktopShutdown(...)` in `electron/main.ts` from the same services the shutdown uses; extend the source assertion in `scripts/task9-graceful-shutdown.test.mjs`. Verify: `node --test --test-force-exit --test-timeout=120000 scripts/task9-graceful-shutdown.test.mjs` passes. Also adds `scripts/task9-graceful-shutdown.test.mjs` to `npm run test:terminals-survive-restart` so CI runs it.

## 3. Check

- [x] 3.1 Run lint, typecheck and the unit test suite. Verify: all pass.
- [x] 3.2 Run `openspec validate --all` and `openspec validate graceful-quit-has-a-deadline --strict`. Verify: this change is valid and reports nothing new.
