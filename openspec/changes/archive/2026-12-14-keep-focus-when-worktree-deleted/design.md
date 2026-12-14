## Context

A project is shown one folder at a time. Each folder has its own Dockview workspace on each device. Which folder is selected and which tab is in front are device-local (ADR-0049, decision 5). They are kept in local storage and never sent to the server.

When a folder goes away, its panels move to General first, and then the folder is deleted:

- **Through Terminay**, the folder delete flow (`useFolderMenuController` → `deleteFolderAndItsPanels`) commits `panel.moveToFolder` once per panel. It then removes the worktree, or deletes the plain folder. "Delete all clean worktrees" and MCP `delete_folder` end the same way.
- **Outside Terminay**, the server's `FolderReconciler.removeFolder` commits the same moves and then `folder.delete`.

Each move is its own server revision. The renderer's projection reconcile pass (`App.tsx`) hands each moved terminal from the old folder's workspace to General's workspace. General adopts it with `activate: false`, because only a move this device requested (`pendingTerminalMovesRef`) is followed, so General's own tab stays in front. Once the folder is gone, `resolveSelectedFolderId` falls back to General and shows that tab.

When the old workspace lets go of its panel in front, Dockview activates a neighbour, and the device's stored memory records that neighbour. That is correct for a later reload. It also means storage alone no longer says which terminal the user was in when a deletion moved the terminals out one at a time.

## Goals / Non-Goals

**Goals:**

- The terminal that was in front of the deleted folder on this device stays in front in the folder it moved to, whichever path deleted the folder.
- It has keyboard focus when its project is on screen and focus is not in another input.
- No other moved panel becomes the tab in front.
- Devices not showing the deleted folder are unaffected.

**Non-Goals:**

- Changing what the server does on deletion, or sending any view state to the server.
- Following a terminal that another device moves out of the folder on screen while that folder still exists. That stays as "Moving a panel between folders" specifies.
- Switching the project on screen, or leaving Home.
- Avoiding the single frame in which General's own tab is shown before the moved terminal is adopted and brought forward.

## Decisions

1. **Decide once the folder is gone, from what this device had in front of it.**
   - The pass asks, per project, whether the remembered (shown) folder is missing from the projection.
   - If it is, the pass asks which terminal this device had in front of that folder, and where that terminal's panel is now.
   - When the panel is in an existing folder of the same project, the device follows it there.
   - This one rule covers every deletion path without new protocol. A pure helper, `terminalToFollowOutOfDeletedFolder` in `folderWorkspaces.ts`, makes the decision so it can be unit-tested.
   - *Alternative considered:* registering a pending move in the delete flow, as the tab menu does. That works only for deletions made through Terminay on this device, not for `git worktree remove` from a shell, so it was rejected.
   - *Alternative considered:* having the server mark the moved panel active. The tab in front is device-local, and the server already makes the last moved panel the project's active panel, so that would be neither per-device nor the right panel.
2. **An in-memory record of each folder's tab in front, beside storage.** `FolderFrontRecord` in `folderWorkspaces.ts` is a module-level, renderer-only record keyed like the storage memory.
   - Every active-panel change not caused by a handover records the session in front, or `null` when a file or folder tab is in front.
   - Typing in a terminal also records it, since a neighbour Dockview brought forward never fires another change when the user starts working in it.
   - When a workspace lets go of its panel in front because the server placed it elsewhere, and this device did not ask for the move, the record keeps the departing terminal as the front for 60 seconds. A move this device asked for is an ordinary choice: the tab that replaces it is recorded as usual. It also notes the neighbour Dockview brought forward, which becomes the front once that window has passed. A folder being emptied hands over each panel in turn, so a further handover within the window, with no choice by the user in between, keeps the first terminal that left and only updates the neighbour.
   - Storage keeps recording what Dockview shows, unchanged, so a reload restores the neighbour.
   - The decision reads only the record. A folder this window never showed has nothing to follow. Storage can predate the deletion by a reload, and it never records a file tab in front.
   - *Alternative considered:* skipping the storage write during a handover. That leaves storage naming a terminal that has left the folder after any ordinary move, until the user picks another tab. A reload, and a later deletion, would then act on it.
   - *Alternative considered:* storage alone. It records the neighbour, and it is best-effort and capped at 64 entries.
3. **Select, then activate, once the terminal is presented.** The terminal is followed once the destination workspace presents it: either adopted in an earlier pass, or adopted in this one.
   - Then the folder is selected and the terminal activated.
   - When the project is on screen (not Home, not another project) and the focused element is the document body or inside a terminal panel, the pass uses `activateTerminal`, keeping any error on screen. That is the same path as choosing the tab, so it focuses xterm and marks the terminal seen.
   - "Focus is in another input" means an input, textarea, select, or editable element that is not xterm's own input. Buttons and the body leave the keys free.
   - Otherwise the pass first holds the terminal's focus for one second (`terminalFocusHold.ts`), then uses `activatePanel` to bring the tab forward. A terminal panel focuses itself a frame after it becomes active, and again when its workspace comes on screen. `TerminalPanel` checks the hold on both paths and stands down, so the keys never leave the input that has them, not even for a frame.
   - *Alternative considered:* putting focus back two frames later. That blurs the input for a frame, which commits or closes inline editors, and it races the workspace's own focus effect, so it was rejected.
   - Until the terminal is presented, the pass retries as it already does.
   - *Alternative considered:* always calling `activateTerminal`. That would mark a background terminal's activity seen, clear its project's error, and take focus from a dialog or a rename field.

Boundary: this stays in the renderer, inside one project's folders. No panel changes project or session identity (ADR-0049). Nothing about the view is sent to the server. No other device's view, and no other project's focus, changes (in the spirit of ADR-0103).

## Risks / Trade-offs

- **The pass runs again while the folder memory still names the gone folder.** → Selecting the destination folder replaces the memory, so the rule fires once per deletion.
- **The record holds entries for folders that never come back.** → They are small, live for one renderer session, and folder ids are never reused.
- **The deletion takes longer than 60 seconds between moving the panel in front and removing the folder.** → The neighbour is treated as the front. That is no worse than today.
- **Another device moves the panel in front out of the folder, and within 60 seconds the folder is deleted.** → This device follows the panel it last had in front. That is acceptable, and rare.

## Migration Plan

None. This is renderer-only behaviour, and rollback is a revert.

## Open Questions

None.
