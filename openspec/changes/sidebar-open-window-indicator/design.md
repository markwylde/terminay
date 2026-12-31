## Context

Dock tabs already use `TerminalAppWindowBadge`. The Folders tree in the sidebar's Tabs list receives the same server ID and each terminal row carries its session ID.

## Goals / Non-Goals

Show the existing indicator on the owning terminal row in the sidebar's Tabs list. This change is scoped to that list.

## Decisions

- Render `TerminalAppWindowBadge` in the terminal row's trailing indicator area before the workflow dial, following the order used by the dock. The row already lets long titles truncate.
- Pass the existing server and session IDs to the shared badge. It reads the current server-scoped window list and per-client unseen state, preserving the terminal-session boundary and giving the dock and sidebar the same count and pulse.
- Keep the badge's accessible image label and tooltip inside the existing tree item. The row remains the focus and activation target.

## Risks / Trade-offs

Long terminal names share the row with the badge, worktree tag, and workflow dial. Check that the label truncates and that the badge is legible against the selected row in both themes.
