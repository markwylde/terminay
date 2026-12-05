# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (agent)
- Change: launch-pages-centre-one-column

## In-Force ADR Context Reviewed

- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the launch layout and the shortcut part are used in more than one place, so they live in the package with kitchen sink entries, and the rules (1, 3, 16, 20, 41) and the guide's exceptions table record the new layout.
- openspec/adr/0157-ui-changes-are-reviewed-against-the-rules-by-a-read-only-model.md - the PR's changed lines are reviewed against the amended rules.
- openspec/adr/0066-choosing-a-project-root-browses-server-directory-names-under-root-change-authority.md - what the chooser offers and how a choice is committed are unchanged; only its presentation moves.

## Repository-Level ADRs Created

- None: no durable architectural decision is introduced.

## Notes

How a launch page is laid out is a UI rule. ADR 0156 makes the package's written rules the one source for those, so the decision is recorded in rules 1, 3, 16, 20 and 41 and the guide's exceptions table, with the user's say from issue #808, rather than in a new ADR.
