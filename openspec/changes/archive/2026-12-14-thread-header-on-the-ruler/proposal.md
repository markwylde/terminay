## Why

With a thread open in a bot tab, the thread panel's Close (X) does not line up with the bot menu's cog directly above it, and the thread's header is a thick bar, 57px next to the bot header's 48px row (#1180). Both break the design system's layout rules: every header's last action ends on the right ruler (rule 3), and a header row with a name and actions is 48px (rule 15). The thread's title and messages also start 18px in, off the 24px left ruler the chat beside them uses (rules 1 and 3).

## What Changes

- The thread panel's header becomes the design system's page header row: one 48px row with "Thread" and the bot's name, and Close as its only action.
- Close ends on the same right ruler as the bot menu's cog above it, at the same button size; the title starts on the left ruler.
- A long bot name ends in an ellipsis; "Thread" and Close stay whole and the row stays one line.
- The thread's messages start on the same left ruler as its title.
- No change to what the header does: Close still closes the thread, and Escape on the separator still closes it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: adds a requirement that the thread panel header is one header row on the rulers, its Close in line with the bot menu above it. The thread panel itself stays specified by `bot-message-log` (Thread panel); its title row still keeps its size under content zoom (`terminay-bots`: Bot chat follows content zoom).

## Impact

- `src/workspace/bots/BotThreadPanel.tsx` and `src/workspace/bots/botPanels.css` (thread header and the thread body's horizontal inset).
- `e2e/bots.spec.ts`: a new test measuring the thread header against the bot header.
- `openspec/specs/terminay-bots/spec.md`: the new requirement is synced in this pull request so its `@covers` tag resolves; the change is archived in a follow-up pull request.
- No protocol, Electron, data or security-boundary change.
