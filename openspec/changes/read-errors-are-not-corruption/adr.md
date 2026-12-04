# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude
- Change: read-errors-are-not-corruption

## In-Force ADR Context Reviewed

- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - decision 2 treats a file that "cannot be read" as corrupt; this change revises that part
- openspec/adr/0003-vault-interface-and-key-protectors.md - secret stores never roll back; unchanged, and a failed read no longer resets them either
- openspec/adr/0150-storage-failures-are-classified-at-the-dispatcher-from-the-error-cause-chain.md - the rethrown system error is what lets a command failure name its storage cause

## Repository-Level ADRs Created

- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - only content read in full can be corrupt; any other read error is reported and leaves every file in place

## Notes

Fixes Gitea #746. The `durable-state-files` change's delta drops "unreadable" from its corrupt-state wording to match.
