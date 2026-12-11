# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: document-close-saves-only-edits

## In-Force ADR Context Reviewed

- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md - the Document view autosaves over the panel's own server file session; this change keeps that session and only narrows when the view saves.
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - read-only grant tabs keep showing a load failure instead of stale content; this change extends the initial content-read failure surface to editable panels without changing grant behaviour.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Behaviour fix within existing capabilities; the specs carry the contract.
