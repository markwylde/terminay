## Why

A bot that saves a trigger with a command over about 6 KB can no longer see,
read or edit it, or see the triggers after it (#1475). `triggers_list` ends
early with no cursor; `triggers_get` fails; and `triggers_create` stores the
trigger, which may run, and then reports an error.

A command may be 32 KiB, but trigger summaries repeat the whole condition in
answers capped at 8 KiB.

## What Changes

- Long text in a trigger summary is shown cut, beside its full size in bytes.
- `triggers_get` reads the full condition, gate or status in slices with a cursor, chosen with `part`.
- A record list page always carries at least one item, reduced to its ID and size when
  it cannot fit, so paging always moves on.
- Create, update and every other trigger write answer within 8 KiB.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: Scoped trigger management bounds trigger summaries and reads
  long fields in slices; list pages always advance.

## Impact

`packages/server-core/src/botService/runtimeTriggers.ts`, `messages.ts` and
their tests. Runtime tool schema of `triggers_get` gains an optional `part`. No
storage, protocol, or UI change.
