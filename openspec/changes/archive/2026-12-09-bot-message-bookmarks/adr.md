# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-09
- Reviewer: Claude
- Change: bot-message-bookmarks

## In-Force ADR Context Reviewed

- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - bookmarks are kept in the bot's message state file beside the log. Their removal rides the log's own durable writes.
- openspec/adr/0135-bot-message-threads-live-in-the-message-log.md - a thread bookmark is a bookmark on the root. Root deletion deletes its replies, and with them their bookmarks.
- openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md - a bookmark of a guest bot's post names that bot as its author.
- openspec/adr/0181-a-servers-bot-order-is-its-store-order-and-a-reorder-names-every-bot.md - capability-gated bot operations follow the `bots.order.v1` pattern with `bots.bookmarks.v1`.
- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the dialog, list place, rail row and widget use design-system components and are held to the UI rules.
- openspec/adr/0028-no-polling-without-owner-approval.md - clients refresh on the `bots.bookmarks.changed` event, never by polling.
- openspec/adr/0002-sqlite-state-repository.md - not used. Bot communication state is already a durable per-bot JSON file (ADR-0093), and bookmarks follow it.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Bookmarks are user-private UI state stored with the log they point into. They deliberately stay out of the runtime event log that bots read. Design decision 2 records this. It applies ADR-0093's authority split rather than setting a new commitment.
