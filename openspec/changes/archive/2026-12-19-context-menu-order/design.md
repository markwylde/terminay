## Context

The app has two context menus. The design system's (`packages/design-system/src/menus.tsx`) sorts destructive items last after a line and has an icon slot and a shortcut. The app's point menu (`src/components/ContextMenu.tsx`), used by the terminal tab, the terminal, file trees, Git changes, folders and bots, draws items in the order given and has neither a shortcut nor a submenu mark. So `TerminalTab` could list Close second, and `TerminalPanel` had nowhere to put a shortcut. File, folder and Git menus list Delete in the middle for the same reason.

The left column's terminal row does not build a menu: it asks the tab to open its own (`terminalTabMenu.ts`). The compact switcher draws the folder menu's entries (`folderMenuModel.ts`) in its own sheet, in the model's order.

## Goals / Non-Goals

**Goals:**
- Rule 27 holds for every caller of the app's point menu, by construction.
- Copy and Paste show shortcuts that the terminal really handles.

**Non-Goals:**
- Replacing the point menu with the design system's `ContextMenu`. They differ in headings, trailing actions, focus on open and the phone sheet, and every caller would change behaviour. ADR-0156 points at one menu in the end; this change narrows the gap without taking that step.
- The compact switcher's sheet menus, which are sheets and not menus at the pointer. They already end with their destructive item.
- Opening submenus on hover. Move to project keeps opening its list on click.
- Making Copy and Paste shortcuts configurable.

## Decisions

1. **Order is the component's job.** A pure `arrangeContextMenuItems(items)` in `src/components/contextMenuItems.ts` moves destructive items after the rest, keeps order within each group, puts one line between the groups, and drops leading, trailing and repeated lines, and any line the caller put between destructive items. A line between two groups that stay is kept, so Rename and Copy path remain apart when Delete leaves the space between them. Headings stay where they are: none introduces a destructive item today. `ContextMenu` keys and measures the arranged rows, and the line it adds has a fixed key. Alternative: reorder `TerminalTab`'s list only. Rejected: the next caller would get it wrong again, and three already do.
2. **Definitions follow the same order.** The terminal tab list and `folderMenuModel` also list the destructive item last, each after a line of its own, so the source reads as the menu does and the compact switcher's sheet, which draws the model directly and adds no line, agrees with the wide menu.
3. **`shortcut` and `submenu` are fields of an item.** The shortcut is a string drawn at the row's end in the secondary text colour inside the button, so it is read after the label. `submenu: true` draws a right chevron and sets `aria-haspopup="menu"`. Move to project opens a menu, not a dialog, so it gets the mark and no ellipsis. Commit & push with AI… keeps its ellipsis: it asks how to commit before it acts. The terminal tab's menus also take the component's menu roles (`keyboard` with `autoFocus: false`, which leaves focus where it is), so the menu that is announced is one. A chevron at the end of a row is not the caret ADR-0166 forbids: it does not point at a button.
4. **One icon slot.** When any item has an icon, every item renders the slot, empty if need be, as the design system's menu does. That menu already sorts destructive items; it now also ignores a line asked for between two of them. It has no item that opens another menu, so it gains no submenu mark until one needs it.
5. **Shortcut labels come from the shared formatter.** `getCommandShortcutLabel`'s formatting is split out as `formatAccelerator(accelerator, isMac)`. The terminal menu formats `CmdOrCtrl+C`/`CmdOrCtrl+V`, the spelling the file uses for ⌘, on macOS and `Ctrl+Shift+C`/`Ctrl+Shift+V` elsewhere, with `isMac` from the same `navigator.platform` test the terminal's key handler uses. A unit test feeds each label's chord to the key handler's own predicates. The copy chord test moves from the handler into a named predicate beside the paste one so it can be tested. In a macOS browser the paste predicate declines ⌘V on purpose and the browser's own paste event does the work, so the label is still true; the test covers the Desktop case.

No security boundary is crossed. Paste still runs from the menu click, which the host's paste grant already covers (ADR-0162).

## Risks / Trade-offs

- [Delete moves in the file, folder and Git menus, which people may have learnt] → it is the rule every other menu follows, and it moves away from the actions people reach for most.
- [A test that finds a menu item by exact text now sees the shortcut too] → the label keeps its own element; tests match on it.
