## Why

On Home, the panel button at the top left shows and hides the Home sidebar, but it is called "Toggle file explorer", which Home does not have. Someone using a screen reader is told about the wrong thing, and is never told whether the sidebar is showing, because the button has no pressed state. In a project the same place in the bar holds "Toggle folders", named for the column it answers for. Design-system rule 35 allows a bare panel icon only as `SidebarToggle`, which is pressed while its sidebar shows (#1334).

## What Changes

- On Home, the bar's leading toggle is named **Toggle Home sidebar**, in its accessible name and its tooltip.
- It states whether the Home sidebar is showing: pressed while it shows, not pressed while it is hidden, with the design system's pressed look.
- It is the design system's `SidebarToggle`, with its icon at the size of the bar's other icons.
- A compact workspace still has no toggle on Home.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `workspace-dashboard`: adds "Home sidebar toggle".

## Impact

- `src/App.tsx` (the leading toggle while Home is selected) and `src/App.css` (its size in the bar).
- E2E: `e2e/home-sidebar.spec.ts` covers the name and pressed state, and its helper tells Home's toggle from a project's.
- A project's **Toggle folders** and **Toggle file explorer** buttons, the command, its shortcut and the compact bar are unchanged. No server, preload or persisted-state changes.
