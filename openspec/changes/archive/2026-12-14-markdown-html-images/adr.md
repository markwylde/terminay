# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Terminay agent (Claude Opus 5.5)
- Change: markdown-html-images

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - file content is untrusted. Preview keeps `html: false` and lets through only five allow-listed, escaped `<img>` attributes. Document renders images through the existing image editor without extra attributes.
- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md - Document stays a view over the panel's own session. Parsing and serialization change inside the view only.
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - a grant tab's Preview drops local image URLs. HTML images pass through the same `normalizePreviewUrls` rule.
- openspec/adr/0206-rich-editor-reports-are-edits-only-after-an-editing-gesture.md - opening a document with `<img>` tags still writes nothing until an edit.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

How each Markdown renderer reads `<img>` is product behaviour, recorded in `documentation-sidebar-and-editor` and `file-viewer`.
