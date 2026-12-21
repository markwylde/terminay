# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-21
- Reviewer: Claude (Opus 5.5)
- Change: bot-action-rows-in-threads

## In-Force ADR Context Reviewed

- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - actions stay server-recorded rows of the message log and are not posts; only their place in it is chosen, by the server.
- openspec/adr/0135-bot-message-threads-live-in-the-message-log.md - one-level threads, derived summaries and explicit `chat_post` threading are kept; the summary derives actions the same way.
- openspec/adr/0153-a-bots-trigger-write-checks-that-triggers-own-revision.md - `threadId` is part of the definition a trigger's revision covers.
- openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md - unaffected: a trigger's thread is in its own bot's log.
- openspec/adr/0225-nothing-caps-a-width.md - the reply bar gains words, not a width cap.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Where an action is recorded is a product rule held by the bot-message-log spec, built on ADR-0134 and ADR-0135 as they stand.
