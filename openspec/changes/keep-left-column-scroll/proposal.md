## Why

Clicking a terminal in the left column can send the whole list back to the top
(issue #1665). The user loses their place and has to scroll down again.

Each folder of a project draws its own left column, so selecting a row that
belongs to another folder draws a new column whose lists start at the top.

## What Changes

- A project's left column keeps where each of its lists is scrolled to: across
  folder selection, the column's tabs, project switches, and hiding and showing
  the column.
- A checks list opened in the tree stays open too, so the rows below it do not
  move.
- Clicking a row that is in view does not move it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-sidebar-layout`: adds that the left column keeps its scroll position.

## Impact

- `src/components/folders/`: the column, the tree and a new scroll memory.
- `src/App.tsx`, which holds each server project's memory.
- No protocol, server, stored state or settings change.
