## Context

`useDockviewPanelLifecycle` reports every panel id in the layout after a drop.
`commitServerPanelOrder` in `src/App.tsx` requires that list to match the
folder's `panelIds` exactly. File, folder, pull request and desktop tabs opened
on this device are Dockview panels with no server panel. The pass that adopts
the snapshot's terminals walks `terminalSessions`, which `panel.reorder` does not
reorder.

## Goals / Non-Goals

**Goals:** committing the dropped order of the folder's canonical panels whatever
else is open beside them, and restoring terminal tabs in it.

**Non-Goals:** persisting device-local tabs or their position; re-sorting the tab
bar of a window that is already open when another device reorders.

## Decisions

- `droppedPanelOrder`, called by `commitServerPanelOrder`, sends nothing unless
  the dropped tab is in the folder's `panelIds`; else it filters the layout to
  those ids, then compares and sends the filtered list. The callback is the one place that
  knows what the server holds; the lifecycle hook keeps reporting the layout as
  it is.
- Adopt terminals in the order of their folder's `panelIds`, so each is appended
  after the ones before it.
- A layout that is missing one of the folder's server panels still sends
  nothing, as the server takes only a complete order.

The boundary touched is between server-owned workspace state and device-local
presentation: only canonical panel ids cross it. The command and the server's
validation are unchanged.

## Risks / Trade-offs

- An open tab bar is not re-sorted when the order changes elsewhere, so a later
  terminal drop commits that bar's order.
