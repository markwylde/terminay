## Context

The design system's `Popup` (`packages/design-system/src/overlays.tsx`) already draws the bleed. Given an `anchor`, it measures the button and places the panel at `target.bottom - 1` (or above). It lines up one side, covers the shared edge with a seam and a fillet, and reports how it joined through `onJoin`, so the button can take `tds-joined` + `data-open` and square its joined corners. `MenuButton`, `Choice` and `StatusBarPopup` use it, and a bot trigger row's ⋯ menu is one of those.

The audit (issue #805) found thirteen panels opened from a button that don't use it:

- **Header popovers** — the notifications bell, the connection menu and the Desktop popover. They hang 3px below the button through `top: calc(100% + 3px)` and draw a rotated-square caret from `.terminal-activity-status--open::after` / `.remote-access-status--open::after` in `src/App.css`.
- **Measured gaps** — the workflow panel's ⋯ (`MENU_GAP = 6`), a terminal tab's macro queue (`rect.bottom + 8`), and the project switcher (`calc(100% + 8px)`).
- **CSS offsets** — the desktop ⋯ menu (`calc(100% + 6px)`), the browser menu bar (`calc(100% + 4px)`) and the recordings zoom presets (`calc(100% + 4px)` upwards).
- **The old point menu used from a button** — `src/components/ContextMenu.tsx` is placed at an (x, y), which callers take from the button's rect or the click point. That covers the folder row ⋯ (and its follow-up Commit & push menu), the folders column Tabs ⋯, a bot file row ⋯ and the + new-project server chooser.

Each of these also carries its own outside-click, Escape and focus code.

## Goals / Non-Goals

**Goals:**
- Every panel opened from a button is the shared `Popup`, anchored to that button: joined from 600px of window, a sheet under it, with no caret and no gap.
- Joining is automatic. Passing `anchor` marks and styles the button.
- Panels that hold cards and forms stay fully usable from the keyboard, and a menu inside a popover works.
- The rules, guide and skill state the requirement. A rules test catches carets, and the E2E suite checks that each converted panel is joined.
- Panels that were dark stay dark.

**Non-Goals:**
- Right-click and long-press menus. They have no button and stay at the pointer.
- Lists that open as you type in a text field: the macro file field suggestions, the macro editor's slash menu, and the recordings zoom field (`ZoomChoice`, which opens on focus and typing). They are not built on `Popup`, because it would take focus from the field. The zoom field's preset list is made flush with its field in CSS (task 4.5), so it no longer floats 4px away.
- Tooltips and hover cards (`FolderDetailsTooltip`, `ProjectTabPeek`), the native application menu the OS draws, and the phone-only compact sheets.
- Dockview's own tab-overflow popover, drawn by `dockview-core` from a control the app does not render. Task 6.3 checks whether Dockview lets the app supply that control. If it does not, the popover is recorded as a follow-up in the PR.
- Restyling the menus' contents. Rows, sections and forms keep their markup inside the popup.

## Decisions

### 1. The popup marks its own anchor

While open, `Popup` sets `data-joined="bottom|top|sheet"` on `anchor.current`. It re-applies the attribute in a layout effect on every render, so a button re-mounted while open, such as a re-rendered tree row, is marked again. On close or unmount it removes the attribute only if the value is still the one it set. Two popups may therefore share an anchor in turn: the folder ⋯ menu, then the Commit & push menu that follows it. The design system styles `[data-joined="bottom"]` (and `top`, `sheet`) with the panel's own fill and colour, an outline on its outer edge in place of any border of its own, and square joined corners, all `!important` and with no transition. The panel's shadow is clipped at the joined edge so it never falls on the button. A product's hover rule (such as `.remote-access-button:hover:not(:disabled)`) out-ranks any plain selector, and the pointer is always over the button just clicked, so anything weaker leaves the button tinted apart from its panel. The E2E check samples the rendered pixels just inside the button's joined edge and asserts they are the panel's colour, which catches a darker button, a shadow over it, and a line across the join. Product rules that recoloured or re-rounded an open header button are deleted (task 3.4). `onJoin` and `tds-joined` keep working.

*Why:* the old contract needed a ref, `onJoin` state, and the caller spreading `className` and `data-open`. Forgetting the last two leaves a well-placed panel under a rounded, unfilled button. React leaves alone any attribute it does not render.

*Alternatives:* a `useJoinedButton()` hook (more ceremony, still forgettable), or a `PopoverButton` wrapper (cannot fit the connection or bell triggers without a slot API).

### 2. Bespoke popovers keep their content and lose their placement

The header popovers, the desktop ⋯ menu, the workflow ⋯ menu, the macro queue, the project switcher and the browser menu bar render their existing bodies as `Popup` children, with `anchor` set to their trigger. Each has a `title` (its spoken name, also the sheet's title) and a `focus` target (its first control, or the checked item). Their own positioning, outside-press, Escape and focus-return code is deleted. The CSS that placed and framed them is deleted, and the frame becomes `.tds-menu`. Widths move to `Popup`'s `width`: 300 for notifications and connections, 380 for the desktop card, 320 for the macro queue.

*Why:* `Popup` already handles moved-out windows, the scheme, overlay exclusivity and the narrow sheet. Seven copies of placement code are where the gaps came from.

*Alternative:* a shared CSS class on the bespoke panels. It can't draw the seam or fillet, can't flip above, and leaves seven placement implementations in place.

### 3. Dark where it was dark

The header popovers, the workflow menu and the macro queue were always dark, with hard-coded light text. They are wrapped in the package's `Dark`, as `StatusBarPopup` already is. Their text colours move to `--tds-*` tokens where that is a one-for-one swap, and stay as they are otherwise.

### 4. Panel mode: Tab stays inside, chords reach the window

`Popup` gains `kind?: 'menu' | 'panel'`, default `'menu'`. A menu closes on Tab, as today. A panel cycles Tab and Shift+Tab among its own focusable controls and lets keydowns with Ctrl, Alt or Meta propagate, so window shortcuts work. Escape still closes it, and every other key stays inside, so nothing reaches a terminal behind it. Cards and lists (notifications, connections, desktop, macro queue, workflow menu with its confirmation, project switcher) use `panel`.

### 5. A popup opened from inside a popup stacks

`useOnlyOverlay(open, close, nested)` keeps a stack. A popup whose anchor sits inside the open topmost popup is pushed on top and leaves it open. Any other opening closes the whole stack first. The topmost has focus, so Escape and its scrim close it first. That makes the desktop ⋯ menu inside the desktop card work and keeps the rule of one at a time everywhere else.

### 6. Plain menus keep their rows and gain an anchor

The folders column Tabs ⋯ and a bot file row's ⋯ keep the app's point-menu rows and pass their button as the menu's `anchor` (decision 7), so their items, keyboard handling and right-click paths stay shared with the folder menu. The + new-project server chooser is a `Popup` anchored to the + button, holding `tds-item` rows under a visible "New project on" heading. It closes whenever the window stops naming servers, so it never reopens by itself.

*Alternative:* rebuilding them as `MenuButton`s. That would fork their rows from the right-click menus that share them, for no visible difference.

### 7. The old point menu can be anchored, and the folder ⋯ is split from right-click

`src/components/ContextMenu.tsx` gains an optional `anchor` ref. With it, its rows render inside `Popup` anchored there (`kind: 'menu'`) without the fixed frame. Without it, behaviour is unchanged. In the folder controller, the `{x, y}` that is currently called "anchor" is renamed `at`. A menu opened from the folder ⋯ button carries the button element as its `anchor`, and right-click carries `at`. The Commit & push menu inherits whichever origin opened the folder menu. The folder ⋯ button gains `aria-haspopup="menu"` and `aria-expanded`.

### 8. The browser menu bar keeps hover-to-switch

`Popup` gains `through?: RefObject<HTMLElement>`, an element its scrim leaves uncovered (a `clip-path` hole over that element's rectangle). The menu bar passes itself, so moving onto File, Edit or the other menus still switches the open menu, and clicking another menu opens it. Each open menu is a `Popup` anchored to its menu-bar button. The menu bar's own `sheet` variant, for narrow windows, is dropped, because `Popup` already shows a sheet there.

### 9. Checks

`packages/design-system/test/rules.test.mjs` gains a CSS check over `src/**/*.css`. A `::before` or `::after` whose block has `rotate(45deg)`, `rotate: 45deg`, or two or more transparent borders, on a selector naming `menu`, `popover`, `dropdown`, `--open` or `caret`, fails and names the file and selector. A static check for `aria-haspopup` without a popup was considered and dropped, because its file-level matching leaks both ways. Joining is checked at runtime instead. `e2e/support/joined-menu.ts` asserts that the button is marked `data-joined`, along with the geometry, and the E2E suite opens each converted panel it can reach.

### Boundaries

This is renderer-only UI. No privileged, project/window or terminal-session boundary is crossed. Panels keep their data and callbacks. `Popup` portals into the design layer of the document that owns the button, so a panel in a moved-out window stays in that window. Keys still never reach a terminal from an open panel, except shortcut chords, which go to the window's own handlers.

## Risks / Trade-offs

- [Existing E2E specs find panels by their old classes or rely on bespoke outside-click timing] → Keep each body's class and role on the content inside the popup, and run every spec that touches the panels through `npm run test:e2e`.
- [The desktop card hosts a live canvas attached through `useSurface`, and portalling moves the node] → The surface attaches by ref after mount, as in the tab view. The desktop E2E covers opening, closing and reopening.
- [Chord pass-through lets a shortcut act while a panel is open] → That matches today's header popovers, which never blocked shortcuts. Plain keys stay inside.
- [The scrim's `clip-path` hole must track the menu bar's rectangle] → Measured with the panel, on resize and on scroll.
- [An open header button now takes the overlay fill] → That is the joined look rule 27 asks for. Before and after screenshots go in the PR.

## Migration Plan

Renderer code only, shipped with the server-bundled UI. Rollback is reverting the commit. No stored state changes.

## Open Questions

- Whether Dockview exposes a hook to replace its tab-overflow popover (task 6.3).
