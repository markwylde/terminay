# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: Claude
- Change: bot-chat-unread-thread-pins

## In-Force ADR Context Reviewed

- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - messages and read positions are unchanged; the change only renders them differently.
- openspec/adr/0135-bot-message-threads-live-in-the-message-log.md - thread summaries and "new" come from the log as today.
- openspec/adr/0100-a-notification-belongs-to-one-terminal-or-one-bot.md - acknowledgement and notifications are untouched.
- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the change uses design-system components and tokens and is held to the written rules (24, 25, 27, 35, 59, 63); the toolbar and pins stay local to the bot chat as single-use pieces.
- openspec/adr/0169-content-zoom-is-one-root-scale-that-content-text-opts-into.md - pin height and toolbar text scale with --content-zoom inside the transcript.
- openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md - guest-authored messages keep their own avatar and name in rows, pins and reply faces.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change is renderer-only presentation inside the bot chat. It follows the design-system rules (24, 25, 27, 35, 59, 63) rather than setting a new architectural commitment.
