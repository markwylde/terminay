## Why

A project with many worktrees and folders, each holding several terminals and open files, makes the left column's Tabs list long, and finding one tab means scrolling and reading every row (#1323). The compact switcher on a phone already filters its list as you type; the wide layout's Tabs list has no way to narrow it, and Cmd+F there does nothing.

## What Changes

- The left column's band gains a **Search tabs** control, at its trailing end before **Tabs actions**, while the Tabs tab is selected.
- The control opens a search field as the first row of the Tabs list. Typing narrows the Folders tree, as you type, to the tabs whose title (as shown, including titles programs set) holds what was typed, and the folders whose name or branch holds it; the field says how many tabs match, and a filter that matches nothing says so and offers Clear search.
- Escape clears the field, then closes it and gives focus back to the control. Each project keeps its filter while the window is open, across selecting tabs in other folders and switching left column tabs.
- With focus in the left column, Cmd+F on macOS and Ctrl+F elsewhere opens the filter (selecting the Tabs tab first if another tab is selected) and focuses it. With focus in a terminal, the same keys keep opening that terminal's own search, and the left column's filter does not open.
- While a filter is typed, the tree draws every shown folder expanded with no collapse control, no New terminal rows, no New folder row and no reordering, without changing any stored collapsed state; count pills keep counting every tab.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-sidebar-layout`: the left column chrome band holds a Search tabs control beside Tabs actions; new requirements for the control, filter matching, the filtered tree, filter feedback and lifetime, and the find chord in the left column and in a terminal.

## Impact

- `src/App.tsx` (per-project filter state, passed to the column).
- `src/components/folders/FoldersColumn.tsx` (band control, search row, live-title filtering, shortcut), `foldersTree.css`.
- `src/components/folders/FoldersTree.tsx` (count pill reads a full count).
- `src/workspace/folderTreeModel.ts` (a pure filter over tree rows).
- `src/components/terminalSearchInteraction.ts` reused for the shortcut chord; the terminal's own search is unchanged.
- Tests: `scripts/folder-tree-model.test.mjs`, a new `scripts/folders-column-search.test.mjs` render test, `e2e/project-sidebar-layout.spec.ts` (including the terminal's own Cmd/Ctrl+F still opening terminal search).
- No server, protocol, persistence or Electron change. The filter is kept per project in the window and never stored.
