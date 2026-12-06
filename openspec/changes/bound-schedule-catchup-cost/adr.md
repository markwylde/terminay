# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: DeepSeek (OpenSpec propose workflow, issue #764)
- Change: bound-schedule-catchup-cost

## In-Force ADR Context Reviewed

- openspec/adr/0022-watch-do-not-poll.md - the fix adds no timer or poll; catch-up stays change-driven.
- openspec/adr/0028-no-polling-without-owner-approval.md - honoured; no poll is introduced.
- openspec/adr/0041-liveness-deadlines-count-only-time-the-measurer-was-running.md - related to wake/late handling; the fix only bounds the work, not the deadline policy.
- openspec/adr/0044-output-path-work-is-proportional-to-the-output-event.md - the same "work is proportional" principle, applied here to a catch-up window.
- openspec/adr/0114-git-watches-never-walk-a-tree-on-the-event-loop-and-skip-what-git-ignores.md - the closest precedent: never block the shared event loop with an unbounded walk.

## Repository-Level ADRs Created

- openspec/adr/0187-schedule-catch-up-cost-is-bounded-and-never-evaluates-every-missed-occurrence.md - schedule catch-up work is bounded and never scales with the number of missed occurrences; the latest time stays exact and the count is capped.

## Notes

The count cap (1000 occurrences) is the only user-visible trade-off and is
recorded in the `automations` and `bot-triggers` spec deltas. The engine and
bot trigger recovery use the same bound. Measurements are recorded in
`openspec/adr/evidence/schedule-catch-up-cost.md`. No in-force ADR needed
revisiting, so no supersession.
