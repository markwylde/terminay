## Why

A bot's chat stops at an arbitrary width (issue #850). In Chat the transcript
is capped at 860 pixels, while the composer under it already spans the pane, so
on a wide window the messages sit in a narrow column on the left with empty
space beside them. The chat should use the full width.

## What Changes

- The Chat transcript fills the width of its scroll area. Its 860px cap
  (`.bots-tx--chat`) is removed.
- A session's transcript in Sessions does the same. It shares the base
  `.bots-tx` rule, whose zoom-scaled 820px cap is removed.
- The thread panel's transcript and every composer already fill their pane and
  are unchanged.
- Content zoom still scales transcript text, but no longer scales a reading
  width, because there isn't one.
- CSS that only existed to cap or uncap these widths is removed: a dead
  composer `max-width` and its stale comment, and the `max-width: none`
  overrides that no longer override anything.
- Design-system rule 20 (prose stops at 640px) records bot transcripts as an
  exception.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: bot transcripts fill their pane's width, and content zoom
  no longer scales a transcript reading width.

## Impact

- `src/workspace/bots/botPanels.css`,
  `packages/design-system/rules/2-wide-windows.md`.
- E2E: `e2e/bots.spec.ts` gains a case showing the chat transcript fills a wide
  pane, as the window widens, and when zoomed.
- No server, protocol, or privileged-host change.
