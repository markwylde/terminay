## Why

Sidebars in Terminay can be resized, but several in a bot tab cannot (Gitea
issue #693). Opening a thread in Chat replaces the resizable context rail with
a thread panel fixed at 400 pixels, so a user loses the sidebar they just sized
and cannot give a long thread more room. The Sessions and Memories lists (340
pixels) and the Files preview (360 pixels) are fixed too. #614 made only the
right-hand rail resizable.

## What Changes

- The Chat thread panel gains a resize separator on its left edge.
- The Sessions and Memories lists gain one on their right edge, and share one
  width.
- The Files preview gains one on its left edge.
- All use the shared pane-edge separator (drag, arrow keys, preview then commit,
  cancel) and a width remembered on the device, shared by every bot.
- Each width is bounded and shrinks, without changing the chosen width, so the
  column beside it keeps at least 420 pixels while the pane's minimum allows.
  Where the layout overlays, hides
  or proportionally sizes the pane, there is no separator.
- The shared separator can also serve a pane on the left of its row.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: adds requirements for the thread panel, Sessions and Memories
  lists, and Files preview being resizable and device-remembered.

## Impact

- `src/components/PaneEdgeSeparator.tsx`: optional side.
- `src/workspace/localViewState.ts`: `botThread`, `botList`, `botFilesPreview`.
- `src/workspace/bots/`: a shared pane width model and hook behind the rail and
  the new panes; `BotChat`, `BotSessionsPanel`, `BotMemoriesPanel`,
  `BotFilesView`, and their CSS.
- Unit and E2E tests. Renderer only; no server, protocol or Electron change.
