## Why

A user who drags a terminal tab to a new place while a file, folder, pull
request or desktop tab is open in the same folder loses the new order on reload,
and other devices and the Folders list never show it. No error is shown (issue
#1465). Two faults cause it. The dropped order is compared with the server's
panel list including device-local tabs, so the lengths differ and nothing is
sent. A reload also adds terminal tabs back in the order their sessions were
created, not the server's panel order.

## What Changes

- A tab drop commits the order of the folder's canonical panels. Device-local
  tabs are left out of the comparison and the command.
- A reload or a newly connected device shows terminal tabs in that order.
- No layout or styling change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-and-project-tabs`: a device-local tab open beside the
  dropped one does not stop the order being committed, and terminal tabs are
  restored in it.

## Impact

- `src/App.tsx` (`commitServerPanelOrder` and terminal adoption),
  `src/workspace/droppedPanelOrder.ts`, `src/workspace/useDockviewPanelLifecycle.ts`.
- Tests: `e2e/terminal.spec.ts`, `scripts/dropped-panel-order.test.mjs`.
- No protocol, server or stored data changes.
