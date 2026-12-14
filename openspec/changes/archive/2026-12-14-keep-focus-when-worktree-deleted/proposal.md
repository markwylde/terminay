## Why

When the terminal a user is working in sits in a worktree folder and that worktree is deleted, the terminal moves to General but the tab in front jumps to General's first terminal, and keyboard focus goes with it. The user loses their place at the moment their working directory has just changed under them (issue #1185).

The cause is in the renderer. General's workspace adopts the moved terminal as one that "merely appeared" (`activate: false`), so General's own tab stays in front, and the selected folder falls back to General.

## What Changes

- When the folder a device is showing is deleted and the terminal that was in front of it lands in another folder, the device selects that folder and puts that terminal in front. This covers a worktree removed through Terminay or outside it, and a plain folder deleted with its terminals moved.
- When that project is on screen, the terminal also takes keyboard focus, unless focus is in another input. In a project not on screen, only that project's selected folder and tab in front change. No focus moves, and no activity is marked as seen.
- Terminals of the deleted folder that were not in front, and any terminal behind a file tab that was in front, are moved without becoming the tab in front.
- A device that was not showing the deleted folder keeps its view unchanged.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `project-folders`: adds the requirement that the terminal in front of a deleted folder stays in front, and focused when its project is on screen, in the folder it is moved to.

## Impact

- Renderer only: `src/App.tsx` (the projection reconcile pass that hands terminals between folder workspaces), `src/workspace/folderWorkspaces.ts` (the decision helper and an in-memory record of each folder's tab in front), and `src/workspace/useDockviewPanelLifecycle.ts`, `src/workspace/terminalFocusHold.ts`, and the two auto-focus paths in `src/components/TerminalPanel.tsx`.
- No protocol, server, or Electron changes. The selected folder and the tab in front stay device-local.
- Tests: unit tests for the helper and the record, and E2E coverage in `e2e/linked-folders.spec.ts`.
