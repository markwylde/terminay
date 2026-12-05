## Context

`McpApprovalStrip` is the inline prompt a terminal shows while one of its MCP requests waits on the user. The in-force ADRs on MCP authority (ADR-0072, refined by ADR-0100) keep the approval server-owned and shown inline with the calling terminal; none fixes where in the pane.

`TerminalPanel` lays its pane out as a flex column: the read-only take-control bar, the approval strip, the xterm root (`flex: 1`), the app-window rail (zero height unless app windows are minimised), and on a touch phone with the keyboard open, the terminal keys row. The workflow panel and drawer are absolutely positioned and reserve their space with the panel's own right and bottom padding, so flex children already stay inside the terminal's area. Because the strip comes before the xterm root, it renders as a band at the top of the pane.

Things already anchored to the bottom of the terminal's area:
- `AppWindowHost` ends every app window's frame at the bottom of `.terminal-app-window-rail`; rows after the rail are never covered.
- `.terminal-panel-bottom-overlays` and `.dictation-overlay` are absolute, offset from the bottom by `--terminal-reserved-bottom` and `--app-window-rail`.

## Goals / Non-Goals

**Goals:**
- Put a terminal's approval prompt at the bottom of its pane, directly below the terminal output, in every layout.
- Nothing drawn over it: app windows, bottom notices and dictation stay clear.
- Keep the answer buttons in view when details are open, also in a short pane.
- Keep the prompt in normal flow, so the terminal gives it rows rather than being covered.

**Non-Goals:**
- Changing the prompt's content, buttons, decisions or attention signals.
- Moving the take-control bar or the degraded-terminal banner.
- Chat approvals, which already appear in the chat.

## Decisions

1. **Reorder, don't overlay.** Render the strip after `.terminal-app-window-rail` and before the terminal keys row. It stays a flex row that reserves its own height, so xterm refits to the remaining rows and nothing covers output or the cursor. An absolute overlay was rejected: it would cover the line the agent is printing.
2. **After the rail, not before it.** `AppWindowHost` treats rows after the rail as off limits, so app windows and minimised tabs end above the prompt with no change to the host. Placing the strip before the rail was rejected: it would sit inside the app windows' frame and a window or bottom sheet would cover it, which matters most for Window Messages approvals raised while a window is open. The keys row stays last, next to the keyboard.
3. **Publish the strip's offset.** The strip measures how far its top is above the bottom of the terminal's area (itself plus any row under it, such as the phone's keys row) and sets `--terminal-mcp-approval` on its pane, removing it when it goes, the same way `AppWindowHost` publishes `--app-window-rail`. A `ResizeObserver` on the strip and on the terminal root catches both the strip resizing and a row appearing under it. `.terminal-panel-bottom-overlays` and `.dictation-overlay` (wide and narrow) add it to their bottom offset; the overlay stack keeps a 56px floor on its max height so a notice like the connection Retry stays usable in a very short pane. A React state round-trip through `TerminalPanel` was rejected: it would re-render the whole panel for a layout-only value.
4. **The drawer overlay opens above the request.** In a short pane the workflow drawer opens as an overlay drawn up from the pane's bottom. While a request waits (`.terminal-panel:has(> .terminal-mcp-approval)`), the overlay's bottom is lifted past the drawer and the request, and its height drops by the request's offset so it still fits the pane. Raising the strip with a `z-index` above the drawer was rejected: rule 30's adherence check forbids raw layers, and no design-system layer token sits between the pane's own layers.
5. **Separator on top, actions pinned.** The strip's working-coloured line moves to `border-top`. The take-control bar, which shared the base rule, keeps its `border-bottom` at the top of the pane. With the details open, the final actions row is `position: sticky; bottom: 0` on the strip's ground, so when the strip hits its `max-height: 60%` and scrolls, Allow one time, Allow this session and Decline stay visible. It is not sticky with the details closed, where the toggle's hit area reaches into its row and the pinned ground would paint over it.
6. **Rule 50 names the exception.** Rule 50 says nothing resizes a terminal; the approval strip always has. The rule, its guide page, the exceptions table and the `terminay-ui` skill gain "an approval prompt at the bottom of its terminal's pane", so the rule and the product agree. This was asked for by the issue owner ("check the design-system rules for banner placement and update them if needed").

No security or architectural boundary is crossed: this is renderer layout only. The server-owned approval, its routing and its decision path are unchanged.

## Risks / Trade-offs

- [The workflow drawer's mode depends on the terminal's rows; the strip takes rows] → Unchanged from today: the strip took the same rows at the top.
- [The phone keys row sits below the prompt] → It belongs next to the keyboard; the prompt sits directly above it and inside the pane, so it rises with the pane when the keyboard opens.
- [A sticky row inside a scrolling strip] → It sits on the strip's own ground, so scrolled details pass under it rather than show through.
