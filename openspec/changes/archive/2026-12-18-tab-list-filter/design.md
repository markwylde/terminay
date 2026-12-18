## Context

The left column (`FoldersColumn`) draws a band of icon tabs (Tabs, Agents, Git) with a ⋯ **Tabs actions** button, and under it the Folders tree (`FoldersTree`) built from `FolderTreeFolderRow[]`. `App.tsx` mounts one `ProjectWorkspace` per (project, folder) and renders `FoldersColumn` only in the active one, so selecting a tab in another folder unmounts the column and mounts a fresh one. Terminal titles are live server state (ADR-0058): the tree draws them through `LiveTerminalTitle` from `TerminalTitleStore`, and `folderTreeRows` keeps only the fallback title.

Below the narrow layout breakpoint the compact switcher replaces the column and already filters its list (`filterCompactSwitcherGroups`). The terminal's own search opens from `TerminalPanel`'s xterm key handler through `isTerminalSearchShortcut` (Command+F on macOS, Ctrl+F elsewhere) while focus is inside the terminal. No app menu accelerator or global handler claims that chord.

The issue's screenshot marks the empty band space beside ⋯ as where the control goes.

## Goals / Non-Goals

**Goals:**
- A Search tabs control in the band that opens a field above the Folders tree, filtering it as you type.
- The find chord opens that field when focus is in the left column, and still opens the terminal's search when focus is in a terminal.
- The same match rules as the compact switcher, plus General's branch, so a word finds the same tabs at every width.

**Non-Goals:**
- Searching the Agents or Git tabs, or terminal contents (the Command Bar and terminal search own those, ADR-0191).
- Storing or syncing the filter.
- Changing the compact switcher.

## Decisions

1. **A pure filter in `folderTreeModel.ts`.** `filterFolderTreeRows(folders, query, titleOf)` returns the folders to show (each with only its shown panels) and the number of tabs shown. `titleOf(panel)` supplies the title the tree shows. Folder name or branch match keeps every panel and the folder, even with no panels; otherwise only panels whose title matches; folders with no shown panel and no name match drop. Trimmed, locale-lower-cased substring matching, as `compactSwitcherModel` does. Alternative: hiding DOM rows inside `FoldersTree` — rejected; the count, the empty state and the withheld controls need the filtered list, and a pure function is unit-testable.

2. **Live titles while filtering (ADR-0058 boundary).** Titles a program sets are never written into workspace rows. While a query is active and the Tabs list is shown, `FoldersColumn` subscribes to `TerminalTitleStore.subscribeAny` and resolves each terminal's title as `store.title(panelId) ?? panel.title`; with no query it does not subscribe, so there is no idle fan-out. The store is read-only here; nothing is committed to the workspace.

3. **Filter state per project in `App`, not in the column.** Because the column remounts per folder, `App` keeps `Map<projectId, { open, query }>` in React state and passes `search` and `onSearchChange` to `FoldersColumn`. It lives as long as the window, is never written to device preferences or the server, and so crosses no workspace, protocol or device boundary.

4. **The design system's `Search` as the first row of the Tabs panel (rules 29, 36).** It filters as you type, shows "N matches", clears on Escape first and respects IME composition. The column passes `count` only when the trimmed text is non-empty, and on Escape in an empty field closes and refocuses the band control. The band control is `IconButton icon="search"` (rule 35 allows a bare Search icon), with `aria-pressed`, drawn at the size and colours of the ⋯ beside it so the 34px band holds both; its rules are scoped under the band so stylesheet order cannot change them. A trailing wrapper holds it and ⋯ so both end on the band's edge with or without ⋯. `SearchToggle` is not used because it binds `/` globally. No match shows `EmptyState` with a Clear search action (rule 41).

5. **While filtering, the tree is fixed in shape.** The column passes `FoldersTree` the filtered folders, an empty collapsed set, and leaves out `onToggleFolderCollapsed`, `onNewTerminal`, `onCreateFolder` and `onReorderFolders`, so the stored collapse state cannot change and no partial order can reach the server. Select, menu, rename and drag-to-folder handlers pass through. Each filtered row carries `panelCount` with the folder's full count, which the pill uses.

6. **Find chord scoped by DOM containment, in capture phase (terminal input boundary).** A capture-phase `keydown` on the column root runs `isTerminalSearchShortcut` with `isMac` from the same `navigator.platform` test `TerminalPanel` uses; on a match it prevents default and stops propagation, then selects Tabs and opens and focuses the field with its text selected. It runs in capture phase so focus anywhere in the column, the band included, is covered; it acts only on targets the column really contains (a portalled menu bubbles through React but is not inside), and leaves alone IME composition and any text field, textarea or contentEditable other than the search field (a row's rename field keeps its keys, as `project-folders` defines). A key pressed in a terminal never enters the column, so terminal input and the terminal's search handler are untouched.

## Risks / Trade-offs

- [A tab's title changes while filtered and stops matching] → it drops out; the live subscription keeps the list and count current.
- [The focused tab is filtered out] → the panel stays focused in the panel area; only its row is hidden.
- [Folders drawn expanded could surprise] → only while text is typed; clearing restores the stored state.
- [Re-rendering the column on every title change while filtering] → bounded to while a query is active, and the filter is linear in tab count.

## Migration Plan

None: client-only presentation. Rollback is reverting the change.

## Open Questions

None.
