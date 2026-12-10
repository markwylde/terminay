# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: oversized-checkpoint-stays-recoverable

## In-Force ADR Context Reviewed

- openspec/adr/0095-session-holders-retain-bounded-terminal-presentation-in-memory.md - holders reuse the shared checkpoint authority with explicit state, tail and pin limits, and resource exhaustion yields an explicit failure; the change keeps every limit and still reports unavailable (via tail overflow) when even the screen cannot fit.
- openspec/adr/0044-output-path-work-is-proportional-to-the-output-event.md - the shrink is a constant number of serializations per checkpoint, not a search proportional to history.
- openspec/adr/0028-no-polling-without-owner-approval.md - recovery after an oversized state is driven by later output and attaches, not by a timer.

## Repository-Level ADRs Created

- None: the change applies existing limits more gracefully and introduces no durable architectural decision.

## Notes

None.
