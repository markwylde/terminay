# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-21
- Reviewer: Claude (Opus 5.5)
- Change: quit-waits-for-terminal-processes

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - ending processes stays in the privileged main process.
- openspec/adr/0035-detached-session-holder-owns-ptys.md - terminals kept by the session holder are not started by Desktop's factory and are not touched.
- openspec/adr/0083-windows-x64-desktop-joins-the-matrix-and-holders-prove-themselves-both-ways.md - Desktop runs on Windows, where node-pty takes no signals.
- openspec/adr/0194-the-server-owns-a-delegated-cgroup-and-terminals-run-below-it.md - the control group release in the same adapter is unchanged.

## Repository-Level ADRs Created

None.

## Notes

The quit already promises to end terminals and to exit. This makes it wait for that, and records no new durable decision.
