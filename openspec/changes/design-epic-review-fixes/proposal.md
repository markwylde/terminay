## Why

Every screen now comes from the design system, but they were moved one area at a time, and a walk through the whole app at 390px and 1280px shows where the areas disagree: side panes with four different left edges and three indent steps, a page that says its name twice, a header whose buttons stop short of the pane, labels in Title Case beside labels in sentence case, one thing counted as "1 files", and a phone that still asks before deleting what a wide window deletes with Undo. This change is the review of the whole epic and the fixes it found.

## What Changes

- **One edge beside a terminal (rules 1, 26, 52).** Files, Changes, Agents, Documentation and the Git tab's pull request and issue rows start 16px in and step 16px per level. They keep their dense rows.
- **Headers end on the pane's edge (rule 20).** A page header's actions end where the page's cards end at every width; the 960px cap on the header is gone. The 640px cap stays for prose and bare fields.
- **A name is said once.** Automations, Workflows, Recordings and Bots do not repeat the page's name above their first card. An unnamed first section keeps a 16px gap under the header from 600px.
- **Tiles line up with cards.** Workflow tiles and their toolbar sit on the card's box from 600px and reach both edges on a phone. Bot tiles do the same.
- **Filters are a filter strip (rule 36).** The pull request and issue scopes use `FilterStrip`.
- **One wording.** "New file", "New folder", "Create file", "Create folder", "Rename worktree", "Rename folder", "Type macro", "Not started", "Date modified", "Date created"; a terminal link's menu reads "Copy text", "Copy link", "Open link", "Open in browser". Waiting text ends with an ellipsis character. A folder says "1 file · 1 folder".
- **One More glyph (rule 35).** The Folders column uses the horizontal More glyph every other surface uses.
- **Undo on a phone (rule 32).** Deleting an automation or a recording on a phone asks nothing and offers Undo in a toast along the bottom edge of the page, as a wide window does.
- **A phone folder list folds its rows (rule 62).** Under 600px a List row is the name over one line of size, date modified and type; nothing scrolls sideways, only Name is headed and the other sorts are under More.
- **Left-overs of the earlier changes.** Bots, Settings, Macros, the MCP install window, Import & Export, the server install guide, the pairing dialog, the Performance window and the Recordings window lose their remaining hand-made controls, raw colours and one-sided insets, listed in `design.md`.
- **One dark page, one urgent colour.** The folder and file viewers' pages use the shared page colour; editors and the terminal keep their own. The shared Needs you mark is the urgent red everywhere, so Home no longer recolours it.
- **The rules say what was decided.** Rules 2, 20, 23, 26 and 54 and the `terminay-ui` skill record the owner's decisions made during the epic: one dark page colour, cards take the pane's width, tiles stay tiles, 16px beside a terminal, and the status bar's buttons are as tall as the bar.

## Capabilities

### New Capabilities

### Modified Capabilities
- `terminal-workspace`: the link menu's items are worded in sentence case.
- `automations`: deleting an automation on a phone offers Undo.
- `recording`: deleting a recording on a phone offers Undo.

## Impact

- `packages/design-system`: `styles.css` (header cap, unnamed first section), `rows.tsx`, `fields.tsx` (`FilterStrip` options take `data`), rules 2, 20, 23, 26, 54, the visual guide, the kitchen sink and both copies of the `terminay-ui` skill.
- `src/`: sidebar trees, Git panel, Agents sidebar, forge views, Home sections, Workflows, Automations, Recordings, Bots, Settings and the management windows, the folder and file viewers, compact (phone) pages.
- `e2e/` and `scripts/`: tests that read the changed labels and structure.
- No server, protocol or stored-data change.
