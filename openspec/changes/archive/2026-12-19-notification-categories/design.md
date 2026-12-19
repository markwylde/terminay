## Context

Server-published notifications are records with a `kind` (ADR-0061, ADR-0100). Two more are client-local: how a server upgrade ended, and a saved file (ADR-0203). `TerminalActivityOverview.tsx` draws four layouts for them, `SavedFileNotificationRow.tsx` a fifth and `homeOverviewWidgets.tsx` a sixth. `mockup/` draws the proposed ones. The header list, phone sheet and Home are dark in either theme today and stay so; the light mockup shows that the tokens hold up, as in the kitchen sink.

## Goals / Non-Goals

**Goals:** one component and one height on every surface; a category on every notification, set where it is raised; a written rule.

**Non-Goals:** changing what is raised, its order, settling or dismissal; grouping or filtering by category; push banners on a phone; toasts.

## Decisions

1. **The icon is the subject, the colour is the outcome.** An agent finishing and an agent waiting share the agent icon and differ in colour. One icon per outcome was rejected: "finished" from an agent and from a command would look the same, which is today's problem. The bot category draws a message bubble, and the agent category the robot.
2. **The wire carries one `category`; the row takes a category and an outcome.** The wire values are agent, bot, terminal, update, file, info, success, warning, error, run-passed and run-failed. The row knows ten categories, with both runs drawn as run. One function in the workspace maps a notification to the pair, so no surface decides. The row says both to a screen reader, as in "Run, failed", because colour alone must not tell two rows apart (rule 7).
3. **The server sets `category` from `kind`, and again whenever the kind changes; a caller may choose only for text it sends.** `agent-*` is agent, `command-finished` and `attention` are terminal, `bot-message` is bot. A sender may pick info, success, warning, error, run-passed or run-failed, as it is the only one who knows how a run went. The rest are refused from a sender, so a process cannot pass its text off as Terminay's own news. This crosses the terminal-session boundary of ADR-0061 decision 7: sent text still selects nothing but one of six marks, and the row still names its server-resolved terminal. The control endpoint validates it, not only the stdio adapter.
4. **Across the server-to-client protocol a category is never grounds for refusal.** The client store derives a missing, unknown or malformed one from `kind`, then falls back to info, so an older or newer server still lists correctly.
5. **Client-local rows and the fallback for a server that publishes nothing set theirs in the window.** The item's `category` is a required field, so a new kind of row that forgets one does not compile.
6. **The design-system package knows no notification records.** It takes words, a category and an outcome; the workspace does the mapping.
7. **Two lines at the row height token** (`--tds-r2`), as a minimum: both lines are single lines, so rows stay equal, and 200% text grows them all alike (rules 6 and 38). Line one is the headline and the age; line two is who, then what was said. The popup widens from 300px to 376px.
8. **More appears when a line is cut or the row has actions.** It offers **Show all text**, then **Show less**, as the Home widget never closes to reset it. It covers the headline too, since a message sent with no title is its own headline. Showing **More** narrows the text it judges, so the row asks whether the text would fit without it, in both states; the answer cannot flip back and forth.
9. **More opens over the list and leaves it open.** In the header the shared popup already stacks. The phone's list is not a shared popup and closes on Escape before anything else sees it, so it leaves Escape alone while a **More** of its own is open. The menu there is a titled sheet with Close, as rule 18 asks of one opened from inside another.
10. **A saved file's actions still go through the host's window-bound token** (ADR-0202); only where they are pressed changes. One runs at a time. A refusal replaces the second line's start, in the error colour, so it is never the part that is cut.
11. **An upgrade's row gets a headline of its own**, "Server upgraded" or "Server upgrade failed", with the sentence it has today as the second line. The notice itself is unchanged.
12. **Rule 65 goes in a new chapter, `7-notifications.md`**, as inserting it would renumber rules that other documents cite. Rule 47 says reasons always wrap; it and the list of exceptions name this one.

## Risks / Trade-offs

- [A 280-character bot message now shows about 40 characters] → its full text is in the bot's chat, where activating the row goes, and in **More**.
- [`one-window-one-server` also changes the Notifications list requirement] → whichever archives second must carry both edits.
- [The category is not in a phone's push banner] → a banner is words from the system's own list; adding an icon there is separate work.

## Approved choices

markwylde approved the design on 2026-12-19 and left the choices to the recommendations:

1. Layout A: two lines, 52px for a mouse and 60px for touch, with the full text under **More**. B, three lines, is not built.
2. The categories as listed, with the icon for the subject and the colour for the outcome.
3. A bot's row shows the message icon, with the bot's small avatar beside its name.
4. A saved file's reveal and open actions are in **More**.

## Open Questions

None.
