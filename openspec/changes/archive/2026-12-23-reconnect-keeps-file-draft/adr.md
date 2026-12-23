# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-23
- Reviewer: Claude (agent), for markwylde
- Change: reconnect-keeps-file-draft

## In-Force ADR Context Reviewed

- openspec/adr/0049, 0050 - plain folders share a root, so a retained draft is keyed by folder too.
- openspec/adr/0195 - a save declares the disk state it replaces; the retained draft keeps that state.
- openspec/adr/0160 - grant tabs are read-only, so they hold no draft.
- openspec/adr/0199 - the BOM stays outside the draft text; a retained draft keeps the flag.
- openspec/adr/0205 - server file sessions are unchanged; a retained draft is held by the renderer, not a session.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Drafts are retained in renderer memory only.
