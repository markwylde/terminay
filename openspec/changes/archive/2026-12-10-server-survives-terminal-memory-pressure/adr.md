# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (proposal reviewed by Antigravity)
- Change: server-survives-terminal-memory-pressure

## In-Force ADR Context Reviewed

- openspec/adr/0189-a-damaged-holder-runtime-in-use-is-replaced-beside-it.md - the current end of the holder line (0035 → 0077 → 0083 → 0086 → 0095 → 0189). Holders outlive the server inside the unit; this change keeps that and places them in `holders/`.
- openspec/adr/0095-session-holders-retain-bounded-terminal-presentation-in-memory.md - holder memory stays bounded; holders are in the protected core.
- openspec/adr/0116-a-session-holder-takes-new-sessions-only-while-its-environment-is-healthy.md - holder health gains a placement fact. Its unit-repair request path is reused for the isolation directives.
- openspec/adr/0145-the-server-desktop-is-one-whole-screen-display-terminay-owns-reachable-only-through-a-private-socket.md - its holder lives in the same unit; it moves to `workload/desktop` and gives up protection.
- openspec/adr/0025-agent-sessions-come-from-a-machine-wide-detection-library.md - agent detection walks process ancestry from the terminal's shell PID, which the wrapper's `exec` keeps.

## Repository-Level ADRs Created

- openspec/adr/0194-the-server-owns-a-delegated-cgroup-and-terminals-run-below-it.md - stop-on-OOM is off. The server and holders are a protected core in a delegated control group, and the workload runs below it at an ordinary OOM score and lower CPU weight, throttled rather than hard-limited.

## Notes

- No in-force ADR is superseded. `KillMode=process` stands.
