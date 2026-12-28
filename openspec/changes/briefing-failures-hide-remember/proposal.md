## Why

A bot is not told that its work failed when newer Remember passes also failed or
timed out: they push real failures out of the next briefing's recent failures,
which can end up empty (#1476). The briefing asks the session index for the 6
latest failed or timed-out executions and drops remember executions afterwards,
so those use up the places.

## What Changes

- The index query for recent failures excludes remember executions, so up to 5
  other failures are listed however many Remember passes failed after them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: Briefings report recent failures states that remember
  executions take none of the 5 places.

## Impact

`packages/server-core/src/botService/runtime.ts` and its tests. No protocol,
storage, or UI change.
