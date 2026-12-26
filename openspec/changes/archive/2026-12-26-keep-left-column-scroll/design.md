## Context

A `ProjectWorkspace` exists per project folder (ADR-0049) and only the active one
draws a `FoldersColumn`. Changing folder therefore mounts a new column. The Tabs
search already survives this by being held by the caller.

## Goals / Non-Goals

- Goal: the column a user is looking at does not move when they select something.
- Non-goal: storing positions, or the narrow layout's drawer, which closes on
  selection.

## Decisions

- **The window holds one memory per server and project** (ADR-0018), as it holds
  the Tabs search. It is a plain mutable object, so scrolling renders nothing.
  Nothing is stored or sent, so no security boundary is crossed.
- **Lists are named by what they show**, not by position: the tree, the Agents
  panel, each Git pane by its pane id, and an item opened in a pane by the item.
- **The column records with a native capture listener**, so portalled menus are
  not heard, and restores in a layout effect before the new column is painted.
- **A list not yet long enough is restored when it is.** A Git pane is drawn after
  its stack is measured and its items are asked for again. The wait ends when the
  user acts on that list or types in its panel, or after ten seconds. A list
  redrawn within a column, as after a cleared search, is restored the same way.
- **The tree's open checks lists, and what they last showed, are kept in the same
  memory**, since a list closing or reloading above a clicked row would move it.

## Risks / Trade-offs

- A list that loads shorter than before shows its own end; after ten seconds it
  is no longer moved. One not drawn at all keeps its position.

## Migration Plan

None: nothing is stored.

## Open Questions

None.

## Alternatives

- One column per project, drawn outside the folder workspaces: the column takes
  most of its content from the folder's workspace, so this is a much larger move
  for the same behaviour.
