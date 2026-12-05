## Why

Every action row in a bot's chat ends with a right-aligned "Open terminal",
"Open workflow" or "Open triggers" link. On a busy chat those links form a
second column of repeated words that adds noise without adding meaning: the
row's description already says what it touched. Some users also want to read
a bot's chat without its tool calls at all.

## What Changes

- An action row with a target is itself the control: activating anywhere on
  the row reveals what it touched. The separate "Open …" link is removed.
- The bot menu gains Hide tool calls (Show tool calls while hidden), after
  Clear all unreads. It hides every action row in Chat and thread panels on
  this device. Tool calls are shown by default.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: action rows open their target themselves; tool calls can be hidden.
- `terminay-bots`: the bot menu offers Hide tool calls / Show tool calls.

## Impact

- `src/workspace/bots/BotActionRow.tsx`, `botActions.ts`, `BotChat.tsx`,
  `BotThreadPanel.tsx`, `BotTab.tsx`, `botPanels.css`, new `toolCallsShown.ts`.
- E2E: `e2e/bots.spec.ts` Terminay actions case.
