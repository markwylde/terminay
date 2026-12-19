# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-19
- Reviewer: Claude (issue #1328)
- Change: macros-and-workflows-save-as-they-change

## In-Force ADR Context Reviewed

- openspec/adr/0219-settings-collections-open-one-level-at-a-time.md - the list and item levels stay; only their header controls change. Its consequence about "a collection saved with its own Save" is conditional; after this change no collection has one, so it needs no superseding ADR.
- openspec/adr/0097-workflows-are-checklists-an-agent-drives-and-terminay-never-runs-a-step.md - templates stay server-owned and are sent as one revisioned change.
- openspec/adr/0128-workflow-steps-form-a-dependency-graph-and-the-plans-shape-is-derived.md - step dependencies are still derived from the outline at save; ids for new steps still come from the server.
- openspec/adr/0158-undo-is-a-removal-held-in-the-window-until-its-toast-is-gone.md - the server cannot restore a removal, so deletions here ask instead of deleting and recreating.
- openspec/adr/0075-management-lives-in-one-settings-surface.md - Macros and Workflows stay categories of the one Settings surface.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. Saving on its own is design-system rule 33.

## Notes

- The shared store and the close grace are implementation details, recorded in design.md.
