# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: bot-chat-sends-at-once

## In-Force ADR Context Reviewed

- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - the log is server-owned; the client only shows unsent entries until the server's stored message replaces them.
- openspec/adr/0135-bot-message-threads-live-in-the-message-log.md - replies are posted with the thread's root; the outbox keeps each entry's thread fixed at send time.
- openspec/adr/0180-a-bot-banner-acts-only-through-actions-its-bot-declared.md - banner actions post user messages outside the composer; they are never matched to a sent message.
- openspec/adr/0169-content-zoom-is-one-root-scale-that-content-text-opts-into.md - unsent rows reuse the chat row classes, so their text opts into content zoom as stored rows do.
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - no effect; recorded actions are not posts.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The outbox is a UI presentation of the existing idempotent post; it adds no protocol, storage or authority commitment.

## Notes

- Considered recording "stored messages echo the idempotency key" as a protocol decision; rejected for now (see design.md).
