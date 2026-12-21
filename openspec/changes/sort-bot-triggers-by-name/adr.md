# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-20
- Reviewer: Claude (Opus 5.5)
- Change: sort-bot-triggers-by-name

## In-Force ADR Context Reviewed

- openspec/adr/0209-a-bot-panel-re-reads-for-server-changes-through-one-live-read-controller.md - the Triggers tab's re-read path is unchanged; ordering is applied to each read's result.
- openspec/adr/0153-a-bots-trigger-write-checks-that-triggers-own-revision.md - unaffected: listing order does not change a trigger's revision.
- openspec/adr/0225-nothing-caps-a-width.md - no layout or width change.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Ordering is a presentation contract recorded in the bot-triggers spec, not an architectural decision.
