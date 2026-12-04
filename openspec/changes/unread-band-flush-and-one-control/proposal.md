## Why

The unread threads band that shipped with the bot screen redesign (#852) is broken in two ways the owner found in the app:

- **A gap above it.** The band is `position: sticky; top: 0` inside a scroller with 20px of top padding. A sticky box stops at the scroller's padding edge, so the band pins 20px below the header and transcript text scrolls past in that gap. The negative top margin moved only where it starts, not where it sticks.
- **Three controls where one will do.** It reads "1 thread with new replies", then Open, then Mark all read. The words already say where pressing would go. Mark all read repeats Clear all unreads in the bot's menu.

No written rule said either thing, so neither the author nor the UI adherence review had anything to hold it to.

## What Changes

- **Rule 63, "Pin a notice flush, and let its words lead".** A notice pinned over a scrolling list sits flush under the header and spans its pane. When it leads to one place, its words are the button, with no Open beside them, and rarer actions go in the page's menu. It is added at the end so no rule is renumbered. The visual guide, the rule-count tests, the `terminay-ui` skill, `AGENTS.md` and the UI adherence review's rule range (1 to 63) follow.
- **The band is pinned flush.** Its sticky offset is the scroller's own top padding, read from one custom property on the scroller, so it meets the header at every width.
- **The band is one button.** Pressing "N threads with new replies" opens the earliest such thread, as Open did. Open and Mark all read go; Clear all unreads stays in the bot's menu.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: "Unread threads band" is flush with the top of the message area, and its words are its one control.
- `design-system`: adds "A pinned notice is flush and its words lead", the contract behind rule 63.
- `ui-adherence-check`: "The review judges only what the pull request changes" accepts rules 1 to 63.

## Impact

- `src/workspace/bots/BotChat.tsx`, `src/workspace/bots/botPanels.css`.
- `packages/design-system/rules/6-long-content.md`, `kitchen-sink/public/guide.html`, `README.md`, `test/rules.test.mjs`.
- `scripts/ui-adherence/review.mjs`, `scripts/bots-ui.test.mjs`, `AGENTS.md`, the `terminay-ui` skill in `.claude/` and `.agents/`.
- Renderer only. No server, protocol or Electron main-process change.
