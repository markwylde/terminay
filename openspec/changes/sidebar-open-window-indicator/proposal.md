## Why

An open Terminay window is visible over its terminal, but the sidebar's Tabs list gives no indication of which terminal owns it. Issue #1918 asks for the existing open-window icon on that terminal's sidebar row.

## What Changes

- Show the existing app-window badge on the owning terminal's row in the project sidebar.
- Keep the same count, unseen pulse, and accessible label as the terminal tab badge.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-app-windows` extends the window badge requirement to terminal rows in the project's sidebar.

## Impact

The shared workspace renderer gains a badge in the Tabs list. A Docker Electron regression test covers the badge from the first window through the last close.
