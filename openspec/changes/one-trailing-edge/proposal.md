## Why

On Home's Workflows page the left side lines up but the right does not (#1006). The header's Display button and each group's "2 working" end on one line. Every card's box runs about 8px past that line, and the card's status and Steps stop about 8px short of it. Three right edges sit within 16px of each other, which reads as a mistake. Rule 3 already says "The trailing edge matches", but only in one sentence and with nothing measuring it. So the shared cards, and the surfaces that copy them, use an inset that only holds the left edge.

The cause is one inset. From 600px the shared settings card (`.tds-card`, also the collection bar), the shared `CardGrid`, and five product surfaces that copy them place their boxes "8px in and 16px short". On the left the box hangs 16px past the 24px edge and its words start on the edge. On the right the box stops 16px from the pane, so it hangs only 8px past the edge and its words end 8px inside it.

## What Changes

- Rule 3 spells out the trailing edge. A header's last action, a group's summary, a card's status and the controls at the end of a card's rows end on the page's edge: 16px from the right under 600px, 24px from 600px. A card's box hangs past both edges by the same amount. The visual guide's rule 3 text says the same, and the kitchen sink draws a ruler on the right as well as the left.
- The design-system spec gains a requirement that the trailing edge is measured the way the leading edge is. The kitchen sink ruler test measures it: a header's last action (a bare icon by its glyph), each group's summary, and each card that ends a full row of a card grid. A second test moves a card and a header one pixel and checks the move is caught.
- From 600px, `.tds-card` and `CardGrid` sit 8px in on both sides, so their words end on the 24px edge.
- The product surfaces that copied the inset do the same:
  - the Workflows tiles in Columns (side by side and rows), whose group headings now pad both sides;
  - the Home overview widget grid;
  - the Tabs dashboard's board, lanes and projects;
  - the Bots roster grid;
  - a bot's chat composer;
  - a bot's Triggers heading, whose New trigger button now ends on the page's edge.
- An E2E test opens Home's Workflows in Stack. It checks that Display, each group's summary, and the card's content, status and Steps end on one line.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: a new requirement, "One trailing edge at every width". "Settings are grouped in cards" says the card hangs evenly.
- `workspace-dashboard`: a new requirement that the Workflows section's cards and tiles end on its header's trailing edge.

## Impact

- `packages/design-system/rules/1-layout.md` (rule 3), `kitchen-sink/public/guide.html`, `kitchen-sink/main.tsx` (right ruler), `kitchen-sink/entries.tsx` (a group summary in the collection demo), `src/styles.css`.
- `src/workspace/workflows/WorkflowsHome.css`, `src/workspace/homeOverview.css`, `src/workspace/workspaceDashboard.css`, `src/workspace/bots/bots.css`, `src/workspace/bots/botPanels.css`.
- `e2e/design-system.spec.ts`, new `e2e/workflows-trailing-edge.spec.ts`.
- Visible change, from 600px only: settings cards, collection bars, card grids, tiles and the bot composer are 8px wider on the right, and their content ends in line with the header. Nothing moves on the left or under 600px. This is renderer CSS only, with no server, protocol or Electron main-process change.
