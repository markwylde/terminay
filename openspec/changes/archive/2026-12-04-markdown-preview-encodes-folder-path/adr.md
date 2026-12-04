# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude
- Change: markdown-preview-encodes-folder-path

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - folder names from a cloned repository are untrusted file-system content; this change keeps them out of the renderer's markup
- openspec/adr/0042-file-previews-that-run-script-use-the-app-view-sandbox.md - Markdown previews render in the workspace and never take markup from the file; unchanged, now also true of the folder path
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - grant tabs turn local links off; that path is untouched

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A bug fix that encodes the folder path when relative Markdown links are resolved, plus a regression test.
