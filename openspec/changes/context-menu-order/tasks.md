## 1. Reproduce

- [x] 1.1 Add `scripts/context-menu-order.test.mjs`: draws the shared `ContextMenu`, and reads the terminal tab and terminal menus from where they are defined. Verified by it failing on unchanged code for the issue's reasons, with the output kept for the pull request.

## 2. Shared menu

- [x] 2.1 Add `arrangeContextMenuItems` in `src/components/contextMenuItems.ts`, and key and measure its result in `ContextMenu`. Verified by 1.1 and `src/components/contextMenuItems.test.ts` (middle, several, only destructive, stray lines), tagged `// @covers design-system: Context menus are built one way`.
- [x] 2.2 Add `shortcut` and `submenu` to `ContextMenuItem`, and the shared icon slot, with styles in `src/App.css` on `--tds-*` tokens. Verified by 1.1 (shortcut, mark, slot with mixed and no icons) and `npm run check:ui` not rising.

## 3. Menus

- [x] 3.1 `TerminalTab`: list Close last after a line, mark Move to project and Move to folder as submenus, and give the three menus their roles. Verified by 1.1, tagged `// @covers terminal-workspace: Terminal tab context menu`.
- [x] 3.2 Split `formatAccelerator` out of `getCommandShortcutLabel`. Add `src/components/terminalClipboardShortcuts.ts` with the copy chord predicate and the two labels. Verified by `src/components/terminalClipboardShortcuts.test.ts`: each label's chord is one the terminal handles on macOS and elsewhere.
- [x] 3.3 `TerminalPanel`: icons on every item of the terminal menu and the link menu, shortcuts on Copy and Paste. Verified by 1.1, tagged `// @covers terminal-workspace: Terminal context menu`, and `scripts/terminal-context-menu.test.mjs` still passing.
- [x] 3.4 `folderMenuModel.ts`: list the destructive entry last after a separator. Verified by the updated `scripts/folder-menu-model.test.mjs` and `e2e/linked-folders.spec.ts`.
- [x] 3.5 Rule 27 says what marks an item that opens another menu, in `packages/design-system/rules/` and `kitchen-sink/public/guide.html`. Verified by a new assertion on both in `packages/design-system/test/rules.test.mjs`.

## 4. Checks

- [x] 4.1 Add the three new unit test files to `package.json` scripts that CI runs. Verified by running those scripts.
- [x] 4.2 `npm run lint`, typecheck, `npm run check:ui`, `npm run test:ui-adherence` and `npx turbo run test:ci --filter=@terminay/design-system` pass.
- [x] 4.3 Sync the deltas into `openspec/specs/`. Verified by `node scripts/spec-coverage.mjs` and `openspec validate --all`.

## 5. End to end

- [x] 5.1 `e2e/context-menu-order.spec.ts`: the tab, sidebar row and terminal menus at 1280 wide, and the tab and terminal menus at 390, with screenshots reviewed. Passes under `npm run test:e2e`.
- [x] 5.2 The suites that open these menus pass under `npm run test:e2e`: `linked-folders`, `terminal`, `terminal-open-selected-path`, `clipboard-read-gesture`, `terminal-move-between-projects`, `file-explorer-sidebar`, `folder-panel`.
