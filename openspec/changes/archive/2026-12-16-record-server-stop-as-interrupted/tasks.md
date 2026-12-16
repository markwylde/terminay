## 1. Record the outcome

- [x] 1.1 Add the exported fixed reason and have startup reconciliation set it on every session it marks interrupted. Verified by a kill-and-restart assertion in `bot-restart.test.mjs`.
- [x] 1.2 Give `closeLive` and `stopBot` a shutdown reason, used only by `shutdown()`, that records interrupted with the fixed reason in both the live and not-live branches. Verified by tests for running, waiting-on-user, starting and retry-waiting executions at shutdown, and that the agent process group ended.
- [x] 1.3 Keep the outcome of a close already in progress, and keep stopped for a user Stop and for a bot stop or disable. Verified by tests for each.
- [x] 1.4 Cancel queued work at shutdown with `server restarted`. Verified by a test with a queued trigger execution.
- [x] 1.5 Cover startup work that succeeds or rejects after shutdown began: the record stays interrupted and no task is handed over. Verified by a test for each.
- [x] 1.6 Cover unconfirmed cleanup at shutdown below the blocking threshold, and at it. Verified by a test asserting state, reason and runner output for each.

## 2. Tell the user

- [x] 2.1 Post the keyed notice at reconciliation for qualifying executions. Verified by tests for chat and trigger executions, two executions of one bot, a second restart, a failed write and a cleared chat.
- [x] 2.2 Post nothing for a trigger execution before hand-over, a remember execution, a check-in, a user-stopped execution, or an interrupted record without the reason. Verified by a test for each.
- [x] 2.3 Confirm no failure execution starts with Investigate failures on, and that an open episode stays open and none opens. Verified by tests for orderly shutdown and crash recovery.
- [x] 2.4 Post before retention and skip retention while shutting down. Verified by a test with an execution beyond the retained count.
- [x] 2.5 Post when the engine is unavailable at startup. Verified by a test.

## 3. Check

- [x] 3.1 Run the bot server tests with `node --test --test-force-exit --test-timeout=120000`, plus typecheck and lint. Verified by each passing.
- [x] 3.2 Run `openspec validate --all`. Verified by this change and every spec passing, with no failures beyond the 13 other changes that already fail on `main`.
