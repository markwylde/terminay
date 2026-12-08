# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-08
- Reviewer: Claude
- Change: holder-runtime-rename-fallback

## In-Force ADR Context Reviewed

- openspec/adr/0095-session-holders-retain-bounded-terminal-presentation-in-memory.md - in force, supersedes ADR-0086 and keeps its runtime-copy commitments, including "every holder of one build runs from that build's single copy", which this change relaxes.
- openspec/adr/0086-a-windows-pipe-admits-only-the-users-principals-and-a-peer-that-proves-the-credential.md - superseded by 0095; read for the §2 runtime-copy wording 0095 carries forward.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - the runtime copy is rebuildable, verified before use, and set aside and rebuilt when damaged. Kept; this change handles a set-aside Windows refuses.
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - supersedes 0088 in part for state files; does not change the runtime copy's verification.

## Repository-Level ADRs Created

- openspec/adr/0189-a-damaged-holder-runtime-in-use-is-replaced-beside-it.md - a copy something runs from is never moved; a damaged one in use is replaced by a uniquely named copy beside it until it is free. Supersedes ADR-0095 (session holders) in part.

## Notes

ADR-0095's other commitments, and ADR-0088, stay in force.
