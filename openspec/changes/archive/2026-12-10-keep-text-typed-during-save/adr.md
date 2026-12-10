# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: keep-text-typed-during-save

## In-Force ADR Context Reviewed

- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md - the Document view edits through the panel's own file session; this change keeps that and only changes how the panel settles its local draft after a save.
- openspec/adr/0022-watch-do-not-poll.md - file changes still arrive by watch; acknowledging the panel's own write is unchanged.
- openspec/adr/0011-security-trust-boundary-model.md - no boundary moves: the renderer only changes its local draft bookkeeping.

## Repository-Level ADRs Created

- None: no durable architectural decision is introduced; this is a renderer bug fix within existing contracts.
