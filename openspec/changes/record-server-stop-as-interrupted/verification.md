# Review and verification — record-server-stop-as-interrupted

## Code review findings, fixed

- Shutdown only paused a disabled bot's queue, so its queued executions and
  pending firings were not cancelled. Shutdown now cancels that queue with
  `server restarted`, whether or not the bot is enabled.
- Shutdown while a startup error was being redacted could schedule a retry, or
  overwrite interrupted with failed. Cancellation is checked again after the
  diagnostics are read, and closing a start clears its retry time.
- Reconciliation could overwrite the interruption reason with a pending firing's
  cancellation reason, which lost the notice. The reason is now kept.

## Verification

| Dimension | Result |
|---|---|
| Completeness | 13/13 tasks, 2 requirements (1 added, 1 modified) |
| Correctness | 2/2 requirements implemented, every scenario covered by a test |
| Coherence | Design followed |

- `bot-server-stop.test.mjs`: 26 passed. Removing the hand-over recheck, and
  posting after retention, fail the three tests that cover them.
- Bot server tests: 816 passed, 18 skipped, none failed. The skipped tests need a
  live container engine and stay unverified.
- `bot-remember-service.test.mjs`, "a line the index already held, unread at step
  1", is flaky independently of this change: 8 of 60 runs failed on the base
  commit and 7 of 60 with it.
- Typecheck and Biome lint pass.
- `openspec validate --all`: this change and every spec pass. The 13 failures are
  other changes, and were there before this one.
- Electron end-to-end tests were not extended or run locally. There is no UI
  change, and *interrupted* sessions and bot posts are shown as before.

## Boundaries

The change stays in server-core. A notice is fixed text and a session ID, posted
only to the owning bot's log. Capability revocation and process-group cleanup are
unchanged and happen before the outcome is recorded.
