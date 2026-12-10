# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (Opus 5.5)
- Change: switch-row-switch-press

## In-Force ADR Context Reviewed

- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the fix belongs in the shared design-system package, so every switch row gets it.
- openspec/adr/0157-ui-changes-are-reviewed-against-the-rules-by-a-read-only-model.md - the change is a UI change and goes through the same rules; it alters no rule (in force as amended by 0174).
- openspec/adr/0174-the-ui-review-looks-at-the-running-app.md - supersedes 0157 in part: UI review looks at the running app, so the fix is checked with presses in the built app and kitchen sink, not by reading CSS.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A styling fix inside one shared component's drawing; it crosses no architectural or security boundary.
