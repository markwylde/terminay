# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-21
- Reviewer: Claude (Opus 5.5)
- Change: bot-attachment-thumbnails

## In-Force ADR Context Reviewed

Depth of review: ADR titles were screened for attachments, transcripts, sizing, zoom and media; none was re-read in full.

- ADR-0201 (attachment preview tabs), as cited in `botMarkdown.ts` - activating a thumbnail still opens the preview tab; unaffected.
- ADR-0225 (nothing caps a width) - thumbnails carry a size and no width cap.
- ADR-0169 (content zoom is a scale that content text opts into) - thumbnails do not opt in.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

This is a presentation change in the renderer.
