# ADR Review Manifest

## ADR Review Completed

- Date of review is 2026-12-29.
- Change `bot-mention-startup-order` addresses issue #1477.

## In-Force ADR Context Reviewed

- `openspec/adr/0093-bots-communicate-through-a-durable-message-log.md` defines the durable message log and fresh executions.
- `openspec/adr/0109-terminay-reports-execution-failures-as-facts-and-the-bot-judges-them.md` defines the reporting and recovery of startup failures.
- `openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md` defines the thread-scoped grant for a mention.
- `openspec/adr/0178-waiting-on-an-agent-has-no-deadline-it-is-watched-by-reminders-and-steering.md` defines the wait for the host's turn.
- `openspec/adr/0232-a-users-mention-gives-the-host-one-closing-turn.md` supersedes part of ADR-0177's decision 4 to schedule a closing turn when a mentioned bot replies.

## Repository-Level ADRs Created

None. The change introduces no durable architectural decision.
