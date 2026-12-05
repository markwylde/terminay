## Context

`BotThreadSummary.authors` is `('user' | 'bot')[]`. A reply posted by another bot (ADR-0177) is stored with `author: 'bot'` and `authorBotId`, so the summary cannot tell it from the log's own bot, and `ReplyBar` draws the log's bot for every `'bot'`.

## Goals / Non-Goals

**Goals:** the reply bar shows who actually replied, by avatar, for one, two, three or more bots and the user.

**Non-Goals:** changing `authors`, which executions read through runtime inspection; storing anything new.

## Decisions

- **Add `replyBots`, keep `authors`.** `authors` keeps its meaning for the bot runtime and for existing clients. `replyBots` lists bot IDs, the log's own included, most recent first and each once, derived from the same replies as the rest of the summary. Mixing user and bot IDs into one array was rejected: `'user'` would collide with the ID namespace by convention only.
- **Faces in recency order, capped at four.** Bots follow `replyBots`; the user's face goes first when `authors[0]` is the user and last otherwise. Four keeps the bar short beside the count.
- **Guest bots by their current profile.** The bar resolves an ID through the same `guestAuthor` lookup guest posts use, so a deleted bot reads as "Deleted bot" and nothing is stored with the summary.
- **Older servers.** A summary without `replyBots` falls back to the log's own bot, which is what the bar showed before.

## Boundaries

The summary is server-derived and read-only for clients; the renderer only maps IDs to profiles it already has. No host, security or project boundary is crossed.

## Risks / Trade-offs

- [A thread with more than four repliers shows four] → the count beside them still gives the total.
