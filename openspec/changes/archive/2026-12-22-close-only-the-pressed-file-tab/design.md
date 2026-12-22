## Context

A window keeps every folder workspace of every project mounted. File, folder and forge item panel ids come from per-workspace counters (`file-1`, `folder-1`, `forge-item-1`), so the same id exists in several workspaces. `terminay-request-close-file` (tab close button, compact switcher) and `terminay-edit-terminal` (compact switcher) are window events carrying only a panel id.

## Goals / Non-Goals

**Goals:** a panel id names at most one panel in a window.

**Non-Goals:** changing terminal panel ids (the server issues them, and the terminal close event also matches the session) or server desktop panel ids (already unique); replacing the window events; `terminay-file-mode-request`, which names a file by path rather than a panel.

## Decisions

- One window-wide allocator (`src/workspace/windowPanelIds.ts`) issues the ids of file, folder and forge item panels.
- Rejected: adding project and folder ids to the close event. It fixes this event only; the switcher's edit event and by-id lookups (`workspaceOfPanel`, the switcher's row keys, MCP panel lookup) would still see duplicates.
- Rejected: random ids. A counter is enough within one renderer, and `crypto.randomUUID` needs a secure context.
- These ids are client presentation state inside the renderer. No project or terminal security boundary is crossed: the change narrows what one request reaches.

## Risks / Trade-offs

- A future panel kind could use its own counter → it takes its id from the allocator, whose comment says why.
