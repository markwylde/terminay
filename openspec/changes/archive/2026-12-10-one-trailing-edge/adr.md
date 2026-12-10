# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: one-trailing-edge

## In-Force ADR Context Reviewed

- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the trailing edge is written into rule 3 and measured in the package's kitchen sink, and product surfaces follow the shared inset.
- openspec/adr/0157-ui-changes-are-reviewed-against-the-rules-by-a-read-only-model.md, as superseded in part by openspec/adr/0174-the-ui-review-looks-at-the-running-app.md - the UI review checks changed screens on the running app against the amended rule 3. ADR 0174 cites a missed rule 3 trailing edge (#854) as a reason for looking at the running app.
- openspec/adr/0186-home-collection-pages-share-one-frame-and-view-vocabulary.md - Workflows and the other collection pages share `PageHeader`, `CollectionBar`, `GroupHead` and `CardGrid`. This change keeps that frame and fixes its geometry in one place.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

This change corrects a layout inset and sharpens an existing rule. It changes no architecture, boundary or contract, so the rules and this change record it, not a new ADR.
