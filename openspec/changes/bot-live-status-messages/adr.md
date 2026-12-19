# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-19
- Reviewer: Claude
- Change: bot-live-status-messages

## In-Force ADR Context Reviewed

- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - edits stay revisions in the one log
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - action entries stay uneditable
- openspec/adr/0135-bot-message-threads-live-in-the-message-log.md - a live message is an ordinary thread root or reply
- openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md - guest posts gain neither edits nor widgets
- openspec/adr/0180-a-bot-banner-acts-only-through-actions-its-bot-declared.md - anything that acts stays in the banner

## Repository-Level ADRs Created

- openspec/adr/0220-a-bot-message-widget-is-drawn-from-known-parts-never-run.md - widgets are parsed into known parts, run nothing, and edits never alert

## Notes

Only the ADRs that bear on bot messages, threads and bot-authored HTML are listed.
