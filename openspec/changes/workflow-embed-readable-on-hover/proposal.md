## Why

Pointing at a workflow shown in a bot's message blanks it: the title, pull
request, dots and current step vanish under a solid fill, and the card is an
empty box until the pointer leaves (issue #1421). The bot's Workflows page draws
the same card and blanks the same way. While the pointer moves, the
fill also flickers, so the card blinks between empty and drawn.

## What Changes

- Pointing at a shown workflow tints the card behind its content. Everything
  it shows stays drawn, in the same place.
- The tint holds for as long as the pointer is where a press opens the steps:
  the whole face but its other controls. The checks beside a pull request are
  text, so a press on them now opens the steps too.
- In a message, which has its own hover fill, the card's tint is one step
  stronger, so the card still stands out from the message.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-workflows`: a shown workflow stays readable while pointed at.

## Impact

- `src/workspace/workflows/WorkflowEmbed.css`, and the Workflows page's
  override in `src/workspace/bots/botPanels.css`. The card is the same
  component in a bot's chat, threads, session transcripts and Workflows page.
- Tests: `scripts/bots-ui.test.mjs`, `e2e/bots.spec.ts`.
