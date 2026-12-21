## Why

From a bot's chat, a user cannot get to that bot's workflows in one press unless one happens to be unfinished (#1429). The context rail's Shortcuts lead to Desktop, Files, Shell, Memories, Bookmarks and Triggers, but not to Workflows. The rail's own Workflows section lists only unfinished workflows and is absent when there are none, so finished ones take a trip through Bot settings.

## What Changes

- The Shortcuts in a bot tab's context rail gain a Workflows row, last, after Triggers, which is the order Bot settings lists its places in. It has an icon, a chevron and, when any are unfinished, their count.
- Pressing it opens the bot's settings tab on its Workflows page, which already lists only that bot's workflows.
- The row is offered whether or not the bot has workflows, and only when the bot's server keeps workflows, as the Workflows page is.

On a tab narrower than 600px the context rail is not shown, with any of its shortcuts. There, Bot settings opens on its list of places, which already has Workflows with its icon, count and chevron. That stays as it is.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-workflows`: the bot's Workflows page is reachable from the context rail's Shortcuts.
- `terminay-bots`: the Bot settings tab's places and the shortcuts that open it name Workflows.

## Impact

- `src/workspace/bots/BotContextRail.tsx`: the row.
- `openspec/specs/bot-workflows/spec.md` and `openspec/specs/terminay-bots/spec.md`: the deltas, synced in this change.
- `openspec/coverage-gaps.json`: `Bot settings tab` leaves the list, now that tests cover it.
- Tests in `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`, with E2E screenshots.
- No protocol, server or permission change.
