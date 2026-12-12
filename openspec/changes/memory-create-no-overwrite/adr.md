# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-12
- Reviewer: Claude (agent)
- Change: memory-create-no-overwrite

## In-Force ADR Context Reviewed

- openspec/adr/0151-a-bots-memory-index-loads-through-the-agents-native-memory-location.md - the index stays a memory file; a create naming an existing `MEMORY.md` is refused like any other.
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - index writes use append and exclusive create; this change reuses the same exclusive create to claim a new memory's name.
- openspec/adr/0188-a-bot-container-is-current-only-on-the-current-bot-image.md - the file helper in the bot image is not changed, so image currency is unaffected.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The create-only flag and claim-then-fill are details of one command, covered by the terminay-bots requirement and design.md.
