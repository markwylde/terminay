## Why

A triggered execution that fails with a long reason wedges its bot: the session and firing report "session cleanup failed; bot remains blocked" instead of the real failure, no failure follow-up starts for it, and the bot's queue is blocked so later work waits (issue #1049). If the bot was already blocked, the firing stays running. The adapter check appends up to 1 KiB of stderr after its own prefix, so its failure reason can exceed the 1 KiB a firing record accepts. The trigger service copies the session's reason into the firing from inside the session store's `changed` listener; the firing store rejects the oversized reason, the error escapes into the session store's `patch`, and the execution's finish path records it as a cleanup failure.

## What Changes

- Every write of a firing bounds its reason: cut to its first 1 KiB of UTF-8 on a character boundary, NUL characters removed, and an empty or whitespace-only result recorded as no reason. A firing write can no longer fail because of its reason.
- Copying an execution's state into its firing cannot throw into the session store or out of the trigger queue's drain. A firing that cannot be updated is logged with its bot and left as it was; other firings of the bot are still updated, and the execution keeps its own outcome.
- The copy compares against the bounded reason, so an unchanged long reason does not rewrite the firing on every session change.

Unchanged: loading `bots.json` still refuses a stored firing whose reason is over 1 KiB.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-triggers`: adds "A firing's reason is bounded" and "Firing bookkeeping does not fail its execution", covering a long failure reason on a triggered execution, a cut inside a multi-byte character, and a firing update that fails.

## Impact

- `packages/server-core/src/botService/triggerState.ts` (firing reason bound), `packages/server-core/src/botService/store.ts` (`putFiring`), `packages/server-core/src/botService/triggers.ts` (`BotTriggers.syncFirings`).
- `packages/server-core/test/bot-triggers.test.mjs`: reproduction and regression tests, and a harness hook for a preparation failure.
- No API, preload, protocol or UI change. No new dependency. Stored data is unchanged.
