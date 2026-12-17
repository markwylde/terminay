## Context

`WorktreeCapture.capture()` in `packages/server-core/src/worktreeCapture.ts` decides what happens when a worktree appears and a terminal panel is established as its creator. It reads one server setting, `moveTerminalsIntoNewWorktreeFolders`: on moves the panel with `panel.moveToFolder`, off records `folder.offer.set`. The folder already records `createdByPanelId`, which draws the worktree's name as a tag on the terminal's row.

A per-tab switch already exists in the same window: **Track activity**, stored as `activityIndicatorsEnabled` on the panel in server-owned workspace state, where absent means on. It is written with `panel.update`.

In-force ADRs that apply: ADR-0049 (folders carry no authority; the server may move a panel between folders on its own), ADR-0051 (a feature learns from the terminal and Git, never from the agent), ADR-0059 (a commit travels as its change).

## Goals / Non-Goals

**Goals:**

- One tab can be kept where it is without changing the server setting.
- The choice is the same on every device and survives restarts and moves.

**Non-Goals:**

- Changing the server setting, its default or its offer for tabs that have not opted out.
- Exposing the switch through MCP, the tab's context menu, or a default for new tabs.
- Moving back a terminal that has already been moved.

## Decisions

1. **Store an optional boolean on the panel: `movesToCreatedWorktree`.** Absent means on, so stored workspaces need no schema version or migration. Alternatives: a device preference (two devices would disagree, and the server makes the decision), or a list of panel ids in server settings (it would outlive the panels).

2. **Off means no move and no offer.** The server setting's offer exists because the user has said nothing about that terminal. Here the user has answered for this tab, and an offer for each new worktree would ask the same question again. The tag still says which worktree the terminal created, and a folder move by hand still works. Alternative: treat the switch as the server setting turned off for one tab. Rejected because a tab that creates many worktrees would leave an offer on every folder.

3. **Decide in `WorktreeCapture.capture()`.** The check goes after the existing skip checks and before the server setting is read. It reads the panel from workspace state at the moment of decision, so a change made before the worktree appears counts. The decision is reported to diagnostics as a new outcome, `opted-out`, which names no path. Attribution in `creatorOf()` is unchanged, so the tag keeps working.

4. **Validate on the server.** Clients are untrusted at the `panel.update` boundary. The reducer refuses `movesToCreatedWorktree` when it is not a boolean or the panel is not a terminal. The value grants nothing: it can only stop an automatic folder move (ADR-0049).

5. **The editor reads the choice from the workspace snapshot, not from Dockview parameters.** Nothing in the tab strip draws it, so copying it into tab parameters would add plumbing in the adoption and transfer paths for no reader. The editor already reads the title sources from that snapshot.

6. **The switch follows Track activity in the same card.** Label: "Move tab to worktree it creates". Detail: "When something in this tab creates a Git worktree, move the tab into that worktree's folder. Turn off to keep the tab where it is." Project tabs do not show it.

7. **`linked-folders` takes the same clauses.** That active change holds full copies of the two requirements modified here. Archiving it later would otherwise remove the exception from the main spec. The scenarios live in a new requirement, so that change still validates (ADR-0214).

## Risks / Trade-offs

- [With the server setting off, a tab whose switch is on is offered the move rather than moved, so the switch's words are not literally true there] → The server setting describes that behaviour, and the spec states which control decides what.
- [A client from before this change saves the tab editor] → It sends a patch without the field, and the stored choice is kept.
- [A server from before this change receives the field] → It drops it when it stores the panel, and the tab keeps moving as it does today.

## Migration Plan

None. The field is optional. Rolling back drops the field and every tab moves again.

## Open Questions

None.
