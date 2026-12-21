## Why

Switching a trigger on or off in a bot's Triggers tab moves its row to the bottom of the list, so the row the user just clicked jumps away and the rest shift up (#1392). The cause: the server lists triggers in stored order, and every save, including a toggle, re-appends the trigger to the end of the stored list.

## What Changes

- The bot protocol's trigger list returns a bot's triggers by name, case-insensitively, with ties broken by trigger id. A save, enable or disable never changes where a trigger appears.
- The Triggers tab orders rows by the same rule, so it stays steady against a server that still lists in stored order.
- The runtime `triggers_list` and `bots_triggers_list` tools keep their existing id order: it is already stable across saves, and `bots_triggers_list` must not order by unredacted names.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-triggers`: adds a requirement that triggers are listed by name and keep their place when enabled, disabled or edited.

## Impact

- `packages/protocol/src/bots.ts`: a shared trigger comparator.
- `packages/server-core/src/botService/triggers.ts`: `BotTriggers.list()` returns triggers in name order. The runtime tools re-sort by id, unchanged.
- `src/workspace/bots/BotTriggersPanel.tsx`: the table and cards render in name order.
- `openspec/specs/bot-triggers/spec.md`: the new requirement, synced in this change so `scripts/spec-coverage.mjs` can match its `@covers` tags.
- Tests in `packages/server-core/test/bot-triggers.test.mjs`, `src/workspace/bots/triggersModel.test.ts` and `e2e/bots.spec.ts`, with E2E screenshots of the list before and after a toggle.
