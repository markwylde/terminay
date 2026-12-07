# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-07
- Reviewer: Claude Code
- Change: bot-wakeups-skip-absorbed-notifications

## In-Force ADR Context Reviewed

- openspec/adr/0149-a-bot-session-waiting-on-background-work-is-asked-whether-it-is-done.md - the done-check that currently rescues stuck sessions after five minutes. Unchanged.
- openspec/adr/0163-a-chat-session-that-ends-without-posting-is-asked-once.md - the chat follow-up turn, which the init accounting must keep distinguishing. Unchanged.
- openspec/adr/0178-waiting-on-an-agent-has-no-deadline-it-is-watched-by-reminders-and-steering.md - no deadlines. This change adds no timer.
- openspec/adr/0028-no-polling-without-owner-approval.md - no timer or polling is added.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. Which Claude Code notifications queue a turn is a provider-protocol detail, recorded as evidence in `openspec/adr/evidence/claude-code-absorbed-task-notifications.md` and in design.md.

## Notes

ADR-0140 is superseded by ADR-0149 and was read as history only.
