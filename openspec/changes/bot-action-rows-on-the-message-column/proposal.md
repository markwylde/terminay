## Why

On a phone, bot Chat wastes its width and its action rows look like stray markings (#1261). Every message sits past a 28px avatar column, so text starts 56px in on a 390px screen. A message's Terminay actions hang below it as a separate stacked list. They start 6px left of the text, ride into the tinted row above, and are not visibly part of the message or execution they belong to. The first attempt only re-aligned the rows to the avatar column. Review on a phone rejected it for the wasted left space, so narrow Chat needs a different layout.

## What Changes

- **Narrow Chat (bot tab under 600px wide):**
  - The avatar becomes a 20px mark on the header line before the name.
  - Message text, thread bars and actions start on the row's 16px edge.
  - An action group of more than one row folds to one full-width summary row: "[icon] N actions · latest ✓", plus "N failed" when any failed. Tapping it opens every row in place, full width.
  - The group joins the block of the message before it: no gap, edge to edge, same tint and selection fill.
- **Wide Chat (600px and up)** keeps the avatar column. The one fix there is that its action rows now start on the message text line and are spaced like a message row (they were 6px off and overlapped the row above).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`:
  - "Action rows in Chat" states where wide Chat's rows start and how the group is spaced.
  - New "Narrow Chat gives its width to the words" covers the inline avatar, the full-width body and the folded action summary inside its message.

## Impact

- `src/workspace/bots/BotActionRow.tsx` (summary row), `botActions.ts` (`summarizeActions`) and its unit test.
- `src/workspace/bots/botPanels.css` (chat column measure, a narrow-Chat `@container bot-tab` block).
- `openspec/specs/bot-message-log/spec.md`, synced in this PR.
- E2E: `e2e/bots.spec.ts`, one case at 390×844 and 1280×850, plus 390 with the summary open.
- No protocol, server or Electron change.
