# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude Code
- Change: bots-reply-in-thread

## In-Force ADR Context Reviewed

- openspec/adr/0135-bot-message-threads-live-in-the-message-log.md - threads stay one level deep in the message log; this change only tells bots which thread to use
- openspec/adr/0163-a-chat-session-that-ends-without-posting-is-asked-once.md - the follow-up text gains where to post; when it fires is unchanged
- openspec/adr/0109-terminay-reports-execution-failures-as-facts-and-the-bot-judges-them.md - needs-human outcome posts are not moved

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Prompt and summary wording only; no stored shape, protocol or authority
change. Decided in issue #817 by the owner.
