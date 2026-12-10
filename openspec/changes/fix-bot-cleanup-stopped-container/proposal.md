## Why

A bot blocked after repeated cleanup failures never recovers if its container stopped while the engine was down: Retry and every new message keep failing with "An earlier execution's processes could not be cleaned up in the bot container", even once the engine is healthy, until Terminay is restarted (issue #1083, GitHub markwylde/terminay#108). The retry tries to confirm cleanup by running `terminay-run --kill` inside the container, which cannot run in a stopped or removed container. Yet such a container has no processes left, so the cleanup it is trying to confirm has already happened.

## What Changes

- Before retrying unconfirmed cleanups, the server reads the state of the bot's container once.
- A container that is missing, or that this server manages for this bot and has definitely stopped (not running, paused or restarting), confirms every unconfirmed cleanup without running anything in it: each is recorded as cleaned, its runner output records that the container was not running, and the bot is unblocked and the message admitted.
- A container state that cannot be read, or that is not clearly stopped, keeps the bot blocked with the existing unconfirmed-cleanup reason.
- A same-named container that this server does not manage for this bot confirms nothing and nothing is run in it, stopped or running; the bot stays blocked.
- A running container that carries this bot's managed labels under another name (the bot renamed it) confirms nothing; the bot stays blocked.
- A plainly running managed container keeps the existing in-container kill retry.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: "Stopping a turn and closing an agent" states that a stopped or missing bot container confirms an unconfirmed cleanup on retry, and adds scenarios for the stopped or removed container, an unreadable or paused container, and a same-named container this server does not manage.

## Impact

- `packages/server-core/src/botService/service.ts` (`retryCleanup`).
- `packages/server-core/src/botService/engine.ts` (`EngineResource.State` gains `Paused` and `Restarting`).
- `packages/server-core/test/bot-cleanup-recovery.test.mjs`, its fixture `test/fixtures/bot-test-runtime.mjs` (inspect override), and `test/fixtures/bot-runtime-relay.mjs` (gains `inspect`, which the trigger suite's blocked-bot recovery now needs).
- No API, preload or UI change. No new dependency.
