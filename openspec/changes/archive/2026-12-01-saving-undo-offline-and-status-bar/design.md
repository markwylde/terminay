## Context

ADR 0156 measures the app against 62 written rules. The screen-by-screen rebuilds (`settings-on-design-system`, `settings-categories-on-design-system`, `bots-on-design-system`, `home-and-automation-on-design-system`, `project-screens-on-design-system`) each listed the rules they left out because they change behaviour: 32, 33, 34, 44, 54, 56 and 57. The design system already has the parts: a toast with Undo, a banner, a lost strip, a popup.

## Goals / Non-Goals

**Goals:** Undo where a deletion can be held back; no Save on a simple setting; no dead submit button; lists that keep what they loaded; a lost connection said in a strip; a status bar each person arranges; one reviewable pull request.

**Non-Goals:** a trash or restore on the server; an offline cache; dropping keys typed while offline; making in-page windows non-modal; saving the bot profile, trigger editor, memory editor, macros or workflows as they change; a per-pane strip for a second server in one window; splitting the status bar's focused summary into several items.

## Decisions

- **Undo is a held removal (ADR-0158).** The server's deletes are final and nothing can restore an automation's history, a recording's file or a memory. So the window holds the removal: the thing leaves its list, and the delete is sent when the toast goes (time, Close, another toast, the page leaving, `pagehide`). Undo sends nothing. A model in `src/shared/undoableRemovals.ts` holds the removals; `useHeldRemovals` gives a list the keys to leave out; `UndoToast` makes a page the host of one scope's toast.
- **The list hosts the toast, not the place that asked.** Deleting from an automation's tab or a recording's replay closes that tab. The automation's tab and the recording's replay bring their list forward first and wait for it. With no host on screen the removal asks through the shared confirmation, as before, so nothing is ever removed without a way back or a question.
- **A row does not flash back.** The hold lasts until the server has answered, and the list keeps the key out for five more seconds while its own data catches up.
- **Edits to a held automation are kept until the delete is sent.** Its editor tab closes, with the existing notice, when the server drops the automation.
- **What still asks, and why.** A bot or a container (the engine removes it), a file on disk (no trash), a device or the server identity (access ends at once), a key or token (cannot be read back), a trigger's memory, an MCP server with saved values, an extension (uninstall runs at once), every Reset (many things at once), and Export (it is a warning about plain text, not a deletion).
- **Limits save on their own (rule 33).** Three numbers with no dependants: a second after the last key, on leaving a field, or on Enter. A draft is tried once, so a refusal does not repeat every second. A wrong value saves nothing and is marked not saved; a refusal keeps what was typed and offers Try again. The draft is not reset after a save, because the person may already be typing in the next field.
- **What keeps its Save, and why.** The bot profile is one batch that changes a bot's authority (MCP access, inspecting other bots), and `terminay-bots` specifies "saving a profile" throughout; trigger and memory editors, macros and workflows are documents with their own leave guard; keys and tokens are secrets.
- **Always-answering buttons (rule 34).** Save name says on its field that a name is needed. Review says whether items or a target are missing and focuses the first tick box of that kind. Left: Install in the MCP window (off while an agent's state is unknown, not a form), New project in the switcher (a permission), Save on an unchanged memory (nothing to make), Export (its row says what is missing).
- **Stale data stays where it already lives (rule 44).** Each list keeps its last load in its existing in-memory projection (`staleSince` on the forge list, `loadedAt` on the automations and bots projections and the recordings library). One function in `src/shared/staleContent.ts` words the notice. A new query never shows the previous query's items. There is no offline cache.
- **One statement of an outage (rule 57).** `terminal-stream-congestion-and-recovery` requires the reconnecting presentation to be the only statement. That surface, which dimmed the workspace, is now the shared lost strip along the bottom edge; it still takes presses, so nothing typed arrives. Held terminal input is unchanged, because `terminal-workspace` requires ordered held input. A Desktop window on a remote server keeps its recovery panel, which also holds Retry connection and the other servers.
- **The status bar arrangement is one device setting (rule 54).** `statusBarItems: { bar, popup }` in the existing settings store, like `showStatusBar`; an item in neither list is not used. A pure model normalises it and makes each move. The focused summary and Pixel stay portal slots and follow their item. Server load is watched only while in view. The existing requirements are not modified: a new one says they describe the default arrangement.
- **Rule 56 is left as it is.** Settings, Macros, Recordings and Remote Control already fill the screen on a phone, exist once and return focus on close. The rule also says the page behind stays usable; `in-page-windows` requires the opposite ("In-page windows are modal") and its focus and Escape behaviour are covered by tests across every window. Changing that is its own change.

## Risks / Trade-offs

- For up to 10 seconds a deleted thing still exists on the server: other devices and MCP clients see it and a held automation can run. Accepted in ADR-0158.
- A window destroyed without `pagehide` never sends the delete; the thing is still there next time. The failure is on the safe side.
- A phone still asks before deleting an automation or a recording, because those pages are not design-system pages and have no toast.
- The stale notices on automations, bots and recordings are not covered by E2E: there is no seam to make those reads fail. Their wording is unit-tested.

## Follow-ups

- Rebuild the phone's Automations and Recordings pages on `Page`, so they get the toast.
- Undo for dismissing notifications and for removing a run or a trigger; these do not ask today.
- Save the bot profile as it changes, as a change to `terminay-bots`.
- Dim actions that need the server while a list is stale; stale notices for the Home Recordings widget, the sidebar's forge sections and the automation terminal page.
- A strip in the pane of a terminal whose (non-primary) server is reconnecting, and a stopped state.
- Status bar: separate Terminal, Folder and Branch items; CPU, memory, network and disk as separate items; Terminay's own load; overflow into the popup; several Spaces and Separators.
- Non-modal management windows (rule 56).
