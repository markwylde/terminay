## Why

When the container engine recovers after Terminay starts, the first message that mentions another bot can start that bot before the host finishes. The mentioned bot can answer without the host's reply in the thread. See issue #1477.

The same reconciliation can temporarily show a restart failure on any live chat message, including a user retry.

## What Changes

- Keep live message dispatches pending through startup reconciliation until their actual start or failure, including when helper removal delays startup.
- Cover engine recovery in the host-first hand-over requirement.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-mentions` specifies how live dispatches keep the host's turn during startup reconciliation, with scenarios for engine recovery, concurrent posts, and a genuine start refusal.

## Impact

Bot service startup reconciliation and server-core mention integration tests.
