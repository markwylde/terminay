# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude (agent)
- Change: every-terminal-joins-its-session-group

## In-Force ADR Context Reviewed

- openspec/adr/0194-the-server-owns-a-delegated-cgroup-and-terminals-run-below-it.md - decides that a terminal's process tree is born in `workload/sessions/<id>`. This change makes that true for the ids the server actually issues, and does not alter the decision.
- openspec/adr/0035 and its refinements through ADR-0189 (detached session holders) - the session id grammar enforced by the holder is reused unchanged.

## Repository-Level ADRs Created

- None: this change implements ADR-0194 as decided. It corrects a name check and introduces no durable decision.

## Notes

None.
