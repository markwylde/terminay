# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude (issue #1043)
- Change: standalone-state-files-durable

## In-Force ADR Context Reviewed

- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - durable replace and recovery by kind; this change applies it to the standalone server's settings, macros and paired devices (in force except the part ADR-0173 supersedes).
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - a read error is not corruption; the helpers already honour it.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change brings three stores in line with ADR-0088; it makes no new decision.
