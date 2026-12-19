## Why

Notifications do not look like one thing (#1380). A bot's message takes six lines, an agent finishing takes three and a server upgrade wraps as far as it likes, so the list is ragged and hard to scan. Most rows carry only a coloured dot, so nothing says at a glance whether a row is about an agent, a bot, a command or an upgrade. Four hand-built layouts in the header list, and a fifth in the Home widget, each chose their own height, mark and text.

## What Changes

- Every notification is drawn by one shared `NotificationRow` in the design system, in the header list, the phone sheet and the Home widget, at one height: two lines, 52px for a mouse and 60px for touch.
- Every notification has a category, shown as a small icon: agent, bot, terminal, run, update, file, info, success, warning or error. The icon's colour says how it went.
- The server sets the category on the record, so every client agrees. `send_notification` takes an optional `category` of info, success, warning, error, run-passed or run-failed, and info is used when none is given.
- Text that does not fit is cut, and **More** on that row shows all of it, and cuts it again. A saved file's actions move into the same **More** menu.
- A bot's row carries a message icon in the mark, with the bot's small avatar beside its name.
- A new design rule, 65, says how a notification is drawn and how to choose a category.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: one shared notification row, its categories, and rule 65.
- `agent-status-and-sidebar`: what a notification row shows; bot rows and saved-file rows use the shared row.
- `mcp-server`: `send_notification` takes a category and `list_notifications` returns it.

## Impact

- `packages/design-system`: new component, kitchen sink entry, rule 65 and its drawing.
- `packages/server-core` notifications, `packages/client-core` notifications: an added `category` field.
- `apps/terminay-server` MCP notification tools.
- `src/workspace`: the header list, phone sheet, Home widget, upgrade and saved-file rows; the old row styles go.
- Not affected: which notifications are raised, when, their order, counting and dismissal; phone push banners; Undo toasts, which rule 32 governs.
