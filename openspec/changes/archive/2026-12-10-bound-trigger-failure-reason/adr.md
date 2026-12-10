# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: bound-trigger-failure-reason

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - trigger sources and firings; unchanged.
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - executions are fresh server-dispatched runs; a firing only records one.
- openspec/adr/0099-a-bot-is-woken-by-its-own-failures-never-by-a-failures-failure.md - a failed triggered execution must reach its failure follow-up; this change stops bookkeeping from replacing that failure with a cleanup failure.
- openspec/adr/0109-terminay-reports-execution-failures-as-facts-and-the-bot-judges-them.md - the execution keeps its real reason as the fact reported.

## Repository-Level ADRs Created

- None: bounding a stored field and isolating a listener are local implementation choices, not durable architectural decisions.

## Notes

No in-force ADR needs revisiting.
