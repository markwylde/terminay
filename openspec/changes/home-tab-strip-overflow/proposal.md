## Why

Open more Home sections than fit in a 1280px window and Home's tab row grows a 10px horizontal scrollbar inside its 34px strip. The scrollbar pushes the labels up and cuts the first and last tabs in half (`'s new`, `Pull requ`), and the row scrolls, which design-system rules 13 and 51 forbid: tabs never scroll. The row also fills faster than it should, because every press of New automation adds another draft tab even when a new automation tab is already open (#1325).

## What Changes

- Home's tab row never scrolls and never draws a scrollbar. It shows only the tabs that fit whole; every other tab waits in the row's existing `∨ N` overflow menu, and no tab is cut by the row's edge.
- Choosing a tab from the overflow menu, or opening something whose tab is in the menu, brings that tab into the row in front, without scrolling the row.
- Reopening a Home section whose tab is open still brings that tab forward ("Home sidebar sections"), now also when that tab is in the overflow menu, and it is covered at 1280px with every section open.
- **BREAKING (behaviour):** New automation brings that server's open blank new-automation tab to the front, with what was typed, instead of opening another. Duplicate, and starting from a template, still open a draft of their own each time.
- Project panel tab rows are unchanged (rule 51: "both rows behave as they do today"). Dockview's overflow menu keeps its own look (ADR-0166 leaves it outside the shared popup until it gets a Terminay control).

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `workspace-dashboard`: adds "Home tab strip never scrolls".
- `automations`: adds "New automation reuses its open draft"; "Automation tabs" no longer says every New automation opens a further draft.

## Impact

- `src/workspace/HomeWorkspace.tsx` (new-automation reuse, tab-row fitting hook), a new `src/workspace/homeTabStripFit.ts` with its unit test, `src/workspace/homeView.css` (Home-scoped tab-row overflow rules).
- E2E: new `e2e/home-tab-overflow.spec.ts`; `e2e/home-tabs.spec.ts` "several drafts" test moves to Duplicate.
- No server, preload, or persisted-state changes; Home tabs stay device-local presentation (ADR-0040).
