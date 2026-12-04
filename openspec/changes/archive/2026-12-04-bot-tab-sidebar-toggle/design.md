## Context

`BotTab` draws a bot's header (`BotHeader`) and, in Chat mode, `BotChat`. On a
wide page the header's actions are an optional Enable/Disable button and the
Chat / Configure switch; on a page under 600px they collapse into a "Bot
settings" `MenuButton`. `BotChat` owns the open thread and draws its right-hand
column: `BotThreadPanel` while a thread is open, otherwise `BotPaneSeparator`
plus `BotContextRail`. Under 600px of page CSS already hides the rail.

The project tab bar in `src/App.tsx` has a trailing `project-tab-sidebar-toggle`
drawn with a hand-written panel-right SVG and raw colours, outside the design
system. Design-system rule 35 allows only Back, Close, Add, Search and More as
bare icons, and `IconButton` only offers those five.

Pane widths are device-local, shared through `useRememberedColumnWidth` and
`localViewState.ts`, which also remembers Home's sidebar visibility.

## Goals / Non-Goals

**Goals:**
- A bot tab toggle that hides and shows the Chat context rail, styled like the
  project tab bar's toggle and built from the design system.
- One device-local choice for every bot tab, followed live across tabs and
  windows on the device.
- Threads keep working whatever the choice.

**Non-Goals:**
- Toggling the Bots section's rail (it has no header toggle; it keeps showing).
- Moving the project tab bar's toggles onto the new component.
- Adding the toggle to the compact header's menu (the rail is never shown there).

## Decisions

1. **A `SidebarToggle` design-system component, with a recorded rule-35
   exception.** Mark Wylde chose a bare icon matching the project tab bar over
   a labelled button. A styled `<button>` in product code would break "use
   Button or IconButton" and the lint behind rule 35, so the exception lives in
   the package: `SidebarToggle({ open, side, off, label })` draws lucide's
   `PanelRight` (or `PanelLeft`) at the icon size, in a square `--tds-hit`
   target, and sets `aria-pressed`, `aria-label` and `title`. Rule 35, the
   visual guide's exception table, both copies of the terminay-ui skill and
   the UI adherence reviewer's prompt (`scripts/ui-adherence/review.mjs`, which
   otherwise marks any other bare icon blocking) name it; a design-system test
   keeps the rule and the guide's table in step. Alternative: extend `BARE_ICONS` —
   rejected because `IconButton` has no pressed state and BARE_ICONS is the
   rule's own list.

2. **Colours by token, not copied.** The project toggle uses raw `rgba`; product
   and package CSS must use `--tds-*` tokens. The component uses
   `--tds-second` at rest, `--tds-strong` when pressed, and the shared hover
   fill, which reads the same on the dark page.

3. **No toggle while a thread is open.** The issue left this open.
   Alternatives: let the toggle also close the thread (surprising: loses the
   user's place); let it silently change the remembered choice behind the
   thread panel (a press with no visible effect); or show it `off` with a
   reason (the reason would live only in a tooltip, which touch cannot read,
   and an unpressed toggle beside a visible right panel misleads). The thread
   panel has its own Close, and the toggle sits last in the header, so taking
   it away moves nothing else. The remembered choice is untouched and applies
   when the thread closes. `BotChat` reports whether a thread is open through
   an `onThreadOpen(open)` callback (cleared when Chat unmounts) so `BotTab`
   can draw the header.

4. **Remembered like Home's sidebar.** `localViewState.ts` gains
   `rememberBotRailVisible` / `recallBotRailVisible` under
   `terminay.view.bot-rail-visible.v1`, defaulting to shown. A
   `useBotRailVisible()` hook mirrors `useRememberedColumnWidth`: in-window
   readers are told on change, other windows follow through the `storage`
   event, and following never writes back.

5. **Hidden rail is not rendered.** When hidden, `BotChat` renders neither the
   separator nor `BotContextRail`, so nothing in it is reachable with Tab and
   its desktop thumbnail stops streaming.

Boundaries: renderer-only. Nothing crosses the renderer/privileged boundary or
reaches the server; the flag is device-local view state like pane widths.

## Risks / Trade-offs

- [A second bare icon weakens rule 35] → The exception is narrow (a sidebar
  toggle beside its column) and listed in the guide's single exception table.
- [Toggle looks slightly different from the raw-CSS project toggle] →
  Same icon, size and states; tokens are the nearest equivalents. Moving the
  project tab bar onto `SidebarToggle` can follow separately.
- [Hidden rail stops the desktop thumbnail] → Intended; it is not visible.
- [The main spec said the bot tab's rail hides in a window of 860px or
  narrower, while the product hides it on a page under 600px] → The change
  modifies "Bots rail in a narrow window" to the page line the code draws by,
  which is the line the toggle follows.
