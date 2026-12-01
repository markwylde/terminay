## Why

Settings and the bots screens are built from the design system and look like one product. Home, the compact switcher, Automations, Workflows and Recordings were not: each drew its own headers, buttons, selects, switches, status chips and cards, with labels and help on the bare page and a different word and colour for the same status on each screen.

## What Changes

- Automations: the list, an automation, a run, the editor and the missed-schedules notice are named cards of rows. Selects are the shared choice, on/off settings are switches, text is the shared field. A run's outcome is one of the shared status words. Delete is under More and asks through the shared confirmation. Save always answers and says what is wrong on its field.
- Home overview: the widget grid stays a grid; each tile is a card with its name and icon above its content, and the lists inside are shared rows. Customise and Done are shared buttons in the header; Reset is under More beside Done.
- Tabs dashboard: List is a card for each project, whose first row is the project; Board and Projects keep their columns and tiles as cards. The filter is the first row of the first card, with the summary and no other words; Group by project stays in the header.
- Workflows: filters are one card with the search first; view options are shared menus and buttons; workflow tiles stay tiles.
- Recordings: the search is the first row, each day is a named card of rows, Replay and Delete are under More on the row, and the replay's facts are a card.
- Compact switcher and compact section pages: shared icon buttons, buttons, search, switches and choices; rows are bands to both edges; both palettes read the shared tokens.
- What's New, Home's empty state, Home's notice and the discard question use the shared page, banner, empty state and confirmation.
- Every screen stays dark, like the workspace around it.
- The design system gains a switch that stands at the end of a row, and column headings that are as wide as their card and leave room for a row's control.

## Capabilities

### New Capabilities

### Modified Capabilities
- `design-system`: a switch at the end of a row; headings of a list in a card line up with its columns.
- `automations`: the screens are built from shared parts in cards, outcomes use the shared status words, deleting asks, Save always answers.
- `workspace-dashboard`: Home's screens are built from shared parts in cards.
- `recording`: the Recordings screens are built from shared parts in cards.

## Impact

- `src/workspace/automations/*`, `src/workspace/HomeOverview.tsx`, `homeOverviewWidgets.tsx`, `WorkspaceDashboard.tsx`, `HomeView.tsx`, `HomeWorkspace.tsx`, `src/workspace/whatsNew/*`, `src/workspace/workflows/*`, `src/workspace/compact/*`, `CompactSwitcher.*`, `src/shared/SharedRecordings*`, `RecordingsCompactPage.tsx`, `src/components/RecordingsWindow.tsx`, their styles; `packages/design-system` (`Switch`, `ColumnHeads`, styles, kitchen sink).
- E2E specs and source-reading tests for these screens drive the new parts by role, name and data attribute.
- `scripts/ui-adherence/counts.json`: native selects, raw colours, window breakpoints and raw layers fall.
- Visible: status words change (Succeeded is Done, Running is Working, an exited terminal is "Stopped, exited", a skipped run is "Stopped, skipped"), times read "Today 22:00", titles are sentence case, the dashboard's heading is "Tabs", an automation's Delete is under More and asks first, a recording's Delete is under More, Workflows' Group, Layout and Notes are menus and its on/off options are switches, past times read "4m" or "6d ago", and a Tabs row ends in its status in words.
