# ADR Review Manifest

## ADR Review Completed

- Date: 2026-11-29
- Reviewer: Claude
- Change: `record-server-stop-as-interrupted`

## In-Force ADR Context Reviewed

- openspec/adr/0109-terminay-reports-execution-failures-as-facts-and-the-bot-judges-them.md - work after hand-over is never replayed; Terminay posts nothing for transient failures before hand-over. The notice covers work cut off after hand-over, and unanswered chat messages.
- openspec/adr/0099-a-bot-is-woken-by-its-own-failures-never-by-a-failures-failure.md - an interruption is not a failure and wakes nothing.
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - the notice is a keyed post in that log.
- openspec/adr/0140-bot-sessions-have-no-time-limit-and-are-watched-by-check-ins.md and openspec/adr/0149-a-bot-session-waiting-on-background-work-is-asked-whether-it-is-done.md - schedules end with the execution, as now.
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - remember executions stay in the background and get no notice.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The bodies read are those bearing on bot executions, failures and the message log; the rest were reviewed by title. The outcome and notice follow the existing interrupted state and the existing background-stopped notice.
