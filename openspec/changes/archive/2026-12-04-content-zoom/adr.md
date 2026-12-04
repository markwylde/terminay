# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (for Mark Wylde)
- Change: content-zoom

## In-Force ADR Context Reviewed

Depth of review: ADRs 0001–0168 were screened by title and searched for "zoom"; none mentions zoom. ADRs 0156 and 0157 were read.

- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the zoom store is host state and stays in the app; the CSS variable is available to the package.
- openspec/adr/0157-ui-changes-are-reviewed-against-the-rules-by-a-read-only-model.md - the chat styling change is reviewed against the UI rules.

## Repository-Level ADRs Created

- openspec/adr/0169-content-zoom-is-one-root-scale-that-content-text-opts-into.md - one root `--content-zoom` scale; content text opts in with CSS; chrome never; no CSS zoom/transform.

## Notes

The highest ADR sequence number in use before this change was 0168.
