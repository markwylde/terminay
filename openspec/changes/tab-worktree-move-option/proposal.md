## Why

When something in a terminal tab creates a Git worktree, the tab moves into that worktree's folder. That is usually what a user wants, but sometimes one particular tab should stay where it is (issue #1314). The only control today is a server-wide setting, so keeping one tab still means turning the move off for every tab.

## What Changes

- The Edit terminal tab window gains a switch, **Move tab to worktree it creates**, on by default.
- With it off, a worktree created from that tab still gets its folder, but the tab stays where it is and the folder does not offer to move it. The tab's row in the Folders tree still carries the worktree's name as a tag.
- Only terminal tabs have the switch. File, folder and project tabs do not show it.
- The choice belongs to the tab: it is stored with the tab on the server, so it holds on every device, after a restart, and when the tab moves to another folder, project or window.
- The server-wide **Move terminals into new worktree folders** setting is unchanged. For a tab whose switch is on, it still decides between moving the tab and offering the move.
- Saving the same window for a file or folder tab opened from the sidebar now works. It failed before, because the server was asked to update a tab that exists only in the window.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-folders`: a terminal tab can opt out of being moved into a worktree it creates; the automatic move and the offer both respect that.
- `terminal-workspace`: the Edit terminal tab card includes the new switch. The same requirement's button order is corrected to match `design-system` (a dialog's action comes last), which is what the window already does.

## Impact

- Server: `packages/server-core/src/workspace.ts` (panel field and patch validation) and `worktreeCapture.ts` (the decision).
- Client: `packages/client-core/src/workspace.ts`, `src/App.tsx`, `src/types/terminay.ts`, `src/shared/SharedEditTabRouteBody.tsx`, `src/shared/serverWorkspaceReconciliation.ts`, and the `packages/shared-ui` edit-tab contract.
- Tests: server-core capture and workspace tests, shared edit-tab tests, `e2e/linked-folders.spec.ts`.
- The active `linked-folders` change modifies the same two `project-folders` requirements; its delta takes the same clauses so that archiving it does not undo them.
- No new dependency, protocol operation, or privileged-host change.
