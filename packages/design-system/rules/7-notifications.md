# Notifications

One rule for everything Terminay tells you about while you are elsewhere.

## 65. Give every notification one shape and one category

Every notification is `NotificationRow`, wherever it is listed. It is two lines: what happened and how long ago, then who and what was said. Every row is as tall as the next: 52px with a mouse, 60px for touch.

- Long text is cut, and **More** shows all of it. This is the one place a reason or an error does not wrap (rule 47), so one long message cannot push the rest away.
- The row's own actions are in **More**. Only More and Dismiss sit on the row.
- The category is set where the notification is raised, never by the screen that lists it.
- The icon says what it is about. Its colour says how it went, and is never the only thing that does: the category and the outcome are read aloud too.

| Category | For | Icon | Colour |
|---|---|---|---|
| `agent` | an agent finished, is waiting or is blocked | `Bot` | done, or needs you |
| `bot` | a Terminay bot posted | `MessageSquare` | news |
| `terminal` | a command finished, or a bell rang | `SquareTerminal` | done, or needs you |
| `run` | CI, a build or an automation ended | `Workflow` | done, or failed |
| `update` | a server upgrade ended | `CircleArrowUp` | done, or failed |
| `file` | a file was saved | `FileDown` | none |
| `info` | anything sent with no category | `Info` | news |
| `success` | sent as a success | `CircleCheck` | done |
| `warning` | sent as a warning | `TriangleAlert` | warning |
| `error` | sent as an error | `CircleX` | failed |

To raise one, give it a category. `send_notification` takes `info`, `success`, `warning`, `error`, `run-passed` or `run-failed`, and is `info` when it says nothing. Terminay sets the others itself. A new kind of news uses a category above. If none fits, add one here and to `NOTIFICATION_CATEGORIES`, not a row of its own.

- **Do:** **One height, one icon each.** A long message ends in an ellipsis and opens from More.
- **Don't:** **A card as tall as its message,** beside a thin row with only a dot.
- **Checked by:** test
