## Why

Right-clicking a terminal tab, or its row in the left column, shows the red **Close** as the second item, one slip away from New terminal and Open settings. **Move to project** opens a second menu but looks like an action that runs at once. The terminal's own Copy and Paste menu has no icons and does not show the shortcuts that do the same thing. Design rule 27 already says how a menu is built; the app's point menu does not enforce it (issue #1339).

## What Changes

- The app's shared point menu (`src/components/ContextMenu.tsx`) arranges its items itself: destructive items go last, after one line, whatever order the caller lists them in. Lines that would lead, trail or double up are dropped.
- The shared point menu gains a shortcut at the end of a row, a mark on a row that opens another menu, and one icon slot down the whole menu whenever any row has an icon.
- The terminal tab menu ends with a line and **Close**. **Move to project** and **Move to folder** carry the submenu mark.
- The terminal menu shows an icon on every row, **Open in tab** and **Copy link** included, and the platform's shortcuts on **Copy** and **Paste**. The menu a tapped link opens gets icons too.
- The menus for files, folders, worktrees and Git changes, which listed **Delete…** in the middle, also end with it, because they use the same component. The compact switcher's folder sheet follows, because it draws the same folder menu model.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: adds how every context menu is ordered and what its rows can carry.
- `terminal-workspace`: adds the terminal tab menu's order and submenu marks, and the terminal menu's icons and shortcuts.

## Impact

- Renderer only. No server, protocol, preload or storage change, and no action is added or removed.
- `src/components/ContextMenu.tsx`, a new pure `src/components/contextMenuItems.ts`, `src/App.css`, `src/components/TerminalTab.tsx`, `src/components/TerminalPanel.tsx`, `src/keyboardShortcuts.ts`, `src/workspace/folderMenuModel.ts`, and rule 27's text in `packages/design-system/rules/` and the visual guide.
- `scripts/folder-menu-model.test.mjs` and `e2e/linked-folders.spec.ts` assert the folder menu's order and change with it. `project-folders` says which actions the folder menu offers, not their order, so its spec is unchanged.
