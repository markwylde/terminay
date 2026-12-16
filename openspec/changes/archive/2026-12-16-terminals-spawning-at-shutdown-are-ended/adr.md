# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude Code
- Change: terminals-spawning-at-shutdown-are-ended

## In-Force ADR Context Reviewed

- openspec/adr/0035-detached-session-holder-owns-ptys.md (decisions 1 and 4 still in force; superseded only for the distribution matrix by ADR-0077) - the holder owns PTYs and a detaching shutdown leaves running terminals for the next server; a process that lands after shutdown began was never a running terminal, so it is killed rather than left to the holder.
- openspec/adr/0071-a-running-terminal-always-has-a-place-someone-can-see.md - a process left in the holder would be recovered into a project of its own; killing late processes keeps a terminal reported as failed from reappearing.
- openspec/adr/0116-a-session-holder-takes-new-sessions-only-while-its-environment-is-healthy.md - spawn failures are unchanged; a failed spawn still gives its place back.
- openspec/adr/0028-no-polling-without-owner-approval.md - an ending shutdown waits on the in-flight spawn promises with one bounded timer; nothing is polled.

## Repository-Level ADRs Created

- None: the change makes the terminal service keep its existing shutdown and session-limit contracts across an awaited spawn and introduces no durable architectural decision.

## Notes

Highest number in use before this change: 0163.
