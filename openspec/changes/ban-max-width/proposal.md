## Why

Screens in Terminay stop part-way across their pane: a form ends at 640px, a list at 960px, a new project sits in a narrow column, a bot's checklist stops before its message does. The space a person made by widening the window is left empty.

markwylde has banned `max-width` in Terminay, on every device, with no exceptions (2026-12-20). The design system's rules 20 and 23 say the opposite, and agents read them before every UI change, so the caps keep coming back (#850, #1324, #1343).

## What Changes

- Every width cap in the app, the design system, the kitchen sink and the hosts' own pages is removed. Content fills its pane.
- Rule 20 becomes the ban. Rule 23 keeps its columns and loses its 960px stop. No rule, skill, spec or kitchen sink page describes an exception.
- A new project, Home with no tabs and an empty folder fill their pane instead of centring a 640px column.
- The workflow panel, the bot side panes and the Home detail preview have no maximum of their own. They can be dragged until the content beside them is at its minimum.
- Breakpoints are written as ranges, `(width <= 599px)`, so `max-width` has no use left in source and the check needs no exception.
- CI fails on any width cap, in a job of its own that takes seconds.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: content fills its pane; a launch page is one column as wide as its pane.
- `pull-request-ci`: a width cap fails CI, in a fourth job that docs-only changes also run.
- `project-start-chooser`, `workspace-dashboard`, `project-folders`: the three launch pages fill their pane.
- `documentation-sidebar-and-editor`: a document fills its pane at every zoom level.
- `terminal-workflows`, `terminay-bots`, `pull-requests-and-issues`: a resizable pane has a minimum and no maximum of its own.
- `terminal-app-windows`: an app window opens 440 pixels wide.

## Impact

- Styles in `packages/design-system`, `src/`, `server.html` and the startup, recovery and About pages.
- `scripts/width-caps/` and one job in `.gitea/workflows/ci.yml`.
- ADR-0225. ADR-0171 and ADR-0214 are superseded in part: a docs-only change runs one more job. Four active changes that restate the old launch column are corrected, so archiving them cannot bring it back.
- No protocol, storage or server change. A width already chosen for a pane is kept.
