## Context

Action rows (ADR-0134) render in `BotActionRow.tsx` with a trailing
`.bots-action__link` button labelled by `actionLinkLabel`. The bot menu is
built in `BotTab.tsx`.

## Decisions

- **The row is a button.** When a row has a target and Chat can reveal it, the
  icon, description, mark, count and time are wrapped in one `<button>` whose
  accessible name is the description. The reveal notice ("This project no
  longer exists") still appears at the row's end. Rows without a target stay
  plain text. `actionLinkLabel` is deleted.
- **Hiding is a per-device view preference.** It is stored in
  `localStorage` (`terminay.bots.tool-calls-shown.v1`), absent meaning shown,
  and read through `useSyncExternalStore` so every open bot tab and thread
  panel updates at once. It applies to all bots, not one: it is a reading
  preference, not a property of a bot. Hidden rows are filtered from the items
  given to `BotTranscript`; the message log, unread position and
  acknowledgements are untouched (the unread divider never sits on an action
  row, so filtering cannot remove it).

## Risks / Trade-offs

- A hidden failed action is not seen. Accepted: the user chose to hide them,
  and the bot's own messages report outcomes.
