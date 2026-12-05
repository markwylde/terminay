# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (agent)
- Change: terminal-retry-survives-a-lost-reply

## In-Force ADR Context Reviewed

- openspec/adr/0041-liveness-deadlines-count-only-time-the-measurer-was-running.md - the new acknowledgement deadline follows it: a deadline found late after a suspension re-arms once instead of failing.
- openspec/adr/0168-remote-connections-carry-only-on-screen-terminals-in-compressed-frames.md - parking/unparking replaces attachments through the same path that is now bounded.
- openspec/adr/0095-session-holders-retain-bounded-terminal-presentation-in-memory.md - fresh presentations used by recovery are unchanged.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Bounding two client waits is a tactical fix within the existing recovery
contract; the spec delta records the behaviour.
