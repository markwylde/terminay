# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude Code
- Change: bot-checks-before-ending-a-silent-chat

## In-Force ADR Context Reviewed

- openspec/adr/0149-a-bot-session-waiting-on-background-work-is-asked-whether-it-is-done.md - the follow-up uses the same open input and never doubles the done check
- openspec/adr/0028-no-polling-without-owner-approval.md - no timer is added; the follow-up is driven by the turn-end event
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - action entries are not posts and do not suppress the follow-up

## Repository-Level ADRs Created

- openspec/adr/0163-a-chat-session-that-ends-without-posting-is-asked-once.md - a chat-triggered session that posted nothing gets one calm follow-up turn

## Notes

Decided in issue #800 by the owner.
