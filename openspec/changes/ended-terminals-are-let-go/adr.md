# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude Code
- Change: ended-terminals-are-let-go

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - release is driven by workspace commits and process exits; nothing is polled.
- openspec/adr/0035-detached-session-holder-owns-ptys.md - held sessions are still ended by the holder on the same workspace change; this change only also lets the server's own record go.
- openspec/adr/0044-output-path-work-is-proportional-to-the-output-event.md - the output path is unchanged; release work happens on exit and panel close, not per output event.

## Repository-Level ADRs Created

- None: the change applies existing session-lifetime rules to ended sessions and introduces no durable architectural decision.

## Notes

Highest number in use before this change: 0162.
