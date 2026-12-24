# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-23
- Reviewer: Claude (with the owner's decisions from the exploration)
- Change: bot-host-answers-after-mentions

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - the closing turn adds no poll; it is driven by session and message events.
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - runtime tools stay scoped to the calling bot; the closing turn uses no wider reach.
- openspec/adr/0138-a-permitted-bot-reads-other-bots-through-allowlisted-runtime-tools.md - unchanged; the closing turn reads only its own channel.
- openspec/adr/0163-a-chat-session-that-ends-without-posting-is-asked-once.md - its chat follow-up stays limited to chat executions, since a closing turn may post nothing.
- openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md - superseded in part by 0232; posts still never start executions.
- openspec/adr/0178-waiting-on-an-agent-has-no-deadline-it-is-watched-by-reminders-and-steering.md - the closing turn waits without a deadline.

## Repository-Level ADRs Created

- openspec/adr/0232-a-users-mention-gives-the-host-one-closing-turn.md - a user's mention also starts one closing execution of the host, once every bot has finished and one has replied; supersedes ADR-0177 in part.

## Notes

- ADR-0177 is left unedited.
