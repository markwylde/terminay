# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (agent)
- Change: serialize-settings-updates

## In-Force ADR Context Reviewed

- openspec/adr/0002-sqlite-state-repository.md - gives the SQLite state repository one serialized writer. It does not govern the JSON settings file; it is cited as precedent only.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - durable replace of the settings file is unchanged; writes are now issued one at a time.
- openspec/adr/0115-settings-are-organised-by-the-place-that-stores-them.md - settings classification is unchanged.
- openspec/adr/0153-a-bots-trigger-write-checks-that-triggers-own-revision.md - same revision-checked write model; unaffected.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Serializing a revisioned repository's writes is an existing pattern: `AutomationRepository`, with ADR-0002 as precedent for the SQLite store. This change applies it to the settings repository. It is a local fix, not a new durable decision.
