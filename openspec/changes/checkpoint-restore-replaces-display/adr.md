# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-18
- Reviewer: Claude (Opus 5.5)
- Change: checkpoint-restore-replaces-display

## In-Force ADR Context Reviewed

- openspec/adr/0168-remote-connections-carry-only-on-screen-terminals-in-compressed-frames.md - parking makes a refused resume, and so a checkpoint into a live emulator, routine on remote connections. Parking is unchanged.
- openspec/adr/0112-terminal-output-may-write-but-never-read-the-viewing-devices-clipboard.md - checkpoint restoration is not live output, so it must not reach the OSC 52 write path; the in-band preparation is written on the same non-live path and keeps the registered handler.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The checkpoint format, its producer, and the attach and resume protocol are unchanged.
