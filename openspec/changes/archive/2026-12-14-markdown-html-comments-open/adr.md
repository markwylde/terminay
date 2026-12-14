# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Terminay agent (Claude Opus 5.5)
- Change: markdown-html-comments-open

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md: file content is untrusted; the placeholder renders markup as text and the Preview keeps `html: false`.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md: the change lives entirely in the workspace bundle the server serves; desktop and web behave identically.
- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md: Document is a view over the panel's own file session; parsing changes stay inside that view and do not touch the session or saves.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

How the Document view's parser accepts plain-Markdown HTML is a product behaviour recorded in `documentation-sidebar-and-editor`, not an architectural commitment.
