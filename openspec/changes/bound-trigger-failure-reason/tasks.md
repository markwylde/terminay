## 1. Reproduce

- [x] 1.1 Add a `failures.prepare` hook to the `bot-triggers.test.mjs` harness and a test where Run now's execution fails preparation with `adapterCheckFailure` carrying 1 KiB of stderr. Verified: on unchanged code it fails; the log shows `bot cleanup failed: ... invalid firing reason` and the firing and session reason is "session cleanup failed; bot remains blocked".
- [x] 1.2 Tighten that test: the session reason is the adapter's own message, the firing reason is its first 1 KiB, a failure follow-up starts, the bot's queue is not blocked, and a following Run now starts an execution. Verified: fails on unchanged code, passes after section 2.

## 2. Fix

- [x] 2.1 Export `BOT_FIRING_REASON_BYTES` and `firingReason` from `triggerState.ts` (NUL removed, `utf8Head` cut, blank to `null`, non-strings unchanged); use the constant in `storedFiring`. Verified: server-core typechecks.
- [x] 2.2 Apply `firingReason` in `BotStore.putFiring` before validation. Verified: a test writes firings whose reasons are 2 KiB, a multi-byte character across 1 KiB, blank, and containing NUL, and each is stored bounded and valid UTF-8; a test that loads a `bots.json` firing with a 2 KiB reason is still refused.
- [x] 2.3 In `syncFirings`, compare and write the bounded session reason. Verified: a test keeps an execution running with a 2 KiB reason across two session changes and sees one firing write.
- [x] 2.4 Guard each firing (and the listing) inside `syncFirings` with `try/catch` and log with bot and firing ids. Verified: a test makes `putFiring` throw for one firing; the error is logged, that firing keeps its record, another firing of the bot is still caught up in the same sync, the session keeps its state and reason, no unhandled rejection occurs, and the bot's queue stays unblocked.
- [x] 2.5 After a failed firing write, retry the bot's sync once after `BOT_FIRING_RESYNC_MS`, and list a bot's sessions only when it has a firing to sync (review findings). Verified: the failure test ticks 30 s and sees the ended execution's firing caught up (fails without the retry); a test leaves a completed execution's firing running across a restart and sees it caught up at start.

## 3. Check

- [x] 3.1 Build (`npx turbo run build --filter=@terminay/server-core...`), run `timeout 1200 npm run test:ci -w @terminay/server-core`, `npm run lint` and `npm run typecheck:workspaces` (run with `npx turbo run typecheck --force` when the turbo cache replays another checkout's log). Verified: all exit 0.
- [x] 3.2 Run `openspec validate bound-trigger-failure-reason` and `openspec validate --all`. Verified: both report no failure in this change.
