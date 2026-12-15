## Why

One failed bot-agent call disabled that agent until the extension host was
restarted (issue #1249). On 14 December the Terminay bot's runtime missed one
call around 20:20. Every execution after that failed at the agent check, 392
over 19 hours, until the server was restarted. The built-in agents' `status()`
always answers ready, so nothing was wrong except the latch.

`BotAgentRuntimeHost.invoke` marks an agent unavailable on any throw, invalid
result or missed deadline, and never clears the mark. The bot service then
reported the failure as "Check its sign-in and rebuild the bot image", although
that branch is only reached when the runtime did not answer.

## What Changes

- A failed bot-agent call fences the agent: `models` and `launch` return
  unavailable and the cached models are dropped.
- `status` always asks the runtime, fenced or not. A valid answer lifts the
  fence. So the next execution's agent check, or the next look at the agent,
  recovers without a restart.
- The agent-check failure reads "The bot agent did not answer its readiness
  check. The next run asks again." It no longer points at sign-in.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `extension-platform`: "Bot agent registration and runtime" says a failed call
  fences models and launch only until status answers again.

## Impact

- `packages/extension-api/src/botRuntime.ts`: fence, probe, and lift.
- `packages/server-core/src/botService/service.ts`: agent-check message.
- Tests: `packages/extension-api/test/bot-agents.test.mjs`,
  `packages/server-core/test/bot-triggers.test.mjs`.
- No protocol, preload or renderer change.
