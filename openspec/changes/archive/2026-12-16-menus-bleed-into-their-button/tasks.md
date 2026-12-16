## 1. Reproduce

- [x] 1.1 Add `e2e/support/joined-menu.ts` (`expectBleedsIntoButton`: no gap, a shared side, square joined corners, no caret pseudo-element) and `e2e/button-menus-bleed.spec.ts` (notifications, connection, folder ⋯, workflow ⋯), plus a desktop-popover check in `e2e/server-desktop.spec.ts`. Verified: on unchanged code `npm run test:e2e -- e2e/button-menus-bleed.spec.ts e2e/server-desktop.spec.ts -g "bleed|Show desktop opens a dropdown"` fails all four, on the caret, the 6px gap and the menu at the click point.
- [x] 1.2 The helper also asserts the button carries `data-joined`, and the spec gains the folders column Tabs ⋯ case. Verified: the spec fails on unchanged code and passes after groups 2–5.

## 2. Design system

- [x] 2.1 `Popup` sets `data-joined="bottom|top|sheet"` on `anchor.current` in a layout effect on every render while open, and on close or unmount removes it only if the value is still its own. Verified: the E2E helper's `data-joined` and square-corner checks pass for callers that pass only `anchor`, including the folder ⋯ handing over to Commit & push.
- [x] 2.2 Style `[data-joined="bottom"|"top"|"sheet"]` in `styles.css` as `.tds-joined[data-open=…]` is styled, winning over product hover and open rules (`!important`, no transition). The button's own border gives way to an outline on its outer edge, and the panel's shadow is clipped at the joined edge. Verified: the E2E helper asserts the hovered button's fill equals its panel's, and that the rendered pixels just inside the button's joined edge are the panel's colour. Both fail on the earlier rules (a hover tint, the shadow darkening the button, the workflow ⋯ border drawing a line across the join) and pass now.
- [x] 2.3 `Popup` `kind: 'panel'`: Tab and Shift+Tab cycle inside, and Ctrl, Alt or Meta chords propagate. `kind: 'menu'` (default) is unchanged. Verified: a DS unit test, or an E2E step on the notifications popover, shows Tab from the last control lands on the first and the popover stays open.
- [x] 2.4 `useOnlyOverlay` keeps a stack. A popup whose anchor is inside the open topmost popup pushes and leaves it open, and any other opening closes the stack. Verified: the header-popover E2E shows another button's popup replaces the open one. The stacked case (the ⋯ menu inside a running desktop card) needs a live remote desktop the E2E stand-in does not provide, so it is checked by review and listed in the PR as untested.
- [x] 2.5 `Popup` `through` ref: the scrim leaves that element's rectangle uncovered. Verified: browser menu bar E2E switches menus by hovering.
- [x] 2.6 Rule 27 in `rules/3-controls-and-overlays.md`, its section in `kitchen-sink/public/guide.html`, and the `terminay-ui` skill (`.claude/` and `.agents/` copies) say that a panel opened from a button bleeds into it, is built on `Popup` with `anchor`, and never uses a caret or arrow. Verified: the `rules.test.mjs` checks "rules and visual guide agree" and "skill is the same in both directories" pass.
- [x] 2.7 Add the CSS caret check to `packages/design-system/test/rules.test.mjs`. Verified: it fails on unchanged `src/App.css`, naming `.terminal-activity-status--open::after`, and passes after 3.4.

## 3. Header popovers

- [x] 3.1 Notifications bell (`TerminalActivityOverview`): body in `<Dark>` `Popup kind="panel"`, anchored to the bell, title "Notifications", focus on the first control, width 300. Remove the outside-click and ref handling in `App.tsx`. Verified: the reproduction case Notifications passes, and the `compact-notifications` and notification specs pass.
- [x] 3.2 Connection menu (`RemoteAccessConnectionMenu`): body in `<Dark>` `Popup kind="panel"`, anchored to the connection button, title "Connections", focus on the first control, width 300. Remove the outside-click and ref handling in `App.tsx`. Verified: the reproduction case Connection passes, and specs that use "Open connection menu" pass.
- [x] 3.3 Desktop popover (`ServerDesktopButton` + `ServerDesktopDropdown`): card in `<Dark>` `Popup kind="panel"`, anchored to the monitor button, title `Desktop · <server>`, focus on the card, width 380. Remove its outside-click and Escape. The desktop ⋯ menu, in the card and in the tab view, is a `Popup` anchored to its ⋯ button and stacks inside the card. Verified: `server-desktop.spec.ts` passes, including the bleed check.
- [x] 3.4 Delete the header caret, its keyframes, the reduced-motion overrides, the absolute placement, and the open and hover background and radius overrides on header buttons from `src/App.css` and `serverDesktop.css`. Verified: `rg "status--open::after|header-popover-caret" src` is empty, and the rules caret check passes.

## 4. Other bespoke popovers

- [x] 4.1 Workflow ⋯ (`WorkflowOptionsMenu`): menu and inline confirmation in `<Dark>` `Popup kind="panel"`, anchored to the ⋯ button, title "Workflow options", focus on the checked item or Cancel. Delete `MENU_GAP`, `MENU_MARGIN`, the placement, the outside-press and Escape listeners, and the `direction` prop. Keys stay out of the terminal. Verified: the reproduction case Workflow passes, and the `workflow-panel-notes`, `workflow-dag` and `home-workflows` specs pass.
- [x] 4.2 Project switcher (`ProjectSwitcherMenu`): list in `Popup kind="panel"`, anchored to the switcher button, title "Projects". Drag reordering and the close × keep working. Verified: specs that open the project switcher pass.
- [x] 4.3 Terminal tab macro queue (`TerminalTab`): popover in `<Dark>` `Popup kind="panel"`, anchored to the macro trigger, title "Macros", width 320. Verified: macro specs that open the queue pass.
- [x] 4.4 Browser menu bar (`ConnectedWebRendererWorkspace`): each open menu is a `Popup` anchored to its menu-bar button, with `through` set to the menu bar. Keep Left/Right between menus. Drop the bar's own `sheet` variant in favour of `Popup`'s. Verified: connected web renderer specs pass.
- [x] 4.5 Recordings zoom presets (`ZoomChoice`): the list stays a field list (not `Popup`). It is placed flush against the field with no gap, and the field's joined corners are square while it is open. Verified: recordings specs that set zoom pass, and the CSS uses `bottom: 100%` with no offset.

## 5. Point menus opened from a button

- [x] 5.1 `src/components/ContextMenu.tsx` takes an optional `anchor` ref. With it, rows render inside `Popup` anchored there, without the fixed frame. Without it, nothing changes. Verified: typecheck passes, and right-click specs are unchanged.
- [x] 5.2 Folder controller: rename the `{x, y}` "anchor" to `at`. The folder ⋯ button passes its own element, right-click passes `at`, and Commit & push inherits the origin. The ⋯ button gains `aria-haspopup="menu"` and `aria-expanded`. Verified: the reproduction case Folder ⋯ passes, and the `file-explorer-sidebar`, `linked-folders` and `folder-panel` specs pass.
- [x] 5.3 Folders column Tabs ⋯ (`FoldersColumn`) is anchored to its button. Verified: the reproduction case Tabs ⋯ passes.
- [x] 5.4 Bot file row ⋯ (`BotFilesView`) is anchored to its button. Verified: the `bots.spec.ts` file actions pass.
- [x] 5.5 + new-project server chooser (`App.tsx`) is anchored to the + button. Verified: specs that create a project on a named server pass.

## 6. Verify

- [x] 6.1 `npm run lint`, `npm run typecheck`, and the design-system and renderer unit tests (bounded `node --test`). Verified: all exit 0.
- [x] 6.2 `npm run test:e2e` on the reproduction spec and every spec named above. Capture after screenshots of each converted panel. Verified: all pass, and screenshots are saved for the PR.
- [x] 6.3 Check whether Dockview lets the app supply its tab-overflow control. Convert it if so, otherwise record it as a follow-up in the PR. Verified: the decision is written in the PR description.
- [x] 6.4 `openspec validate --all`. Verified: this change is valid, and no new failures appear against main.
