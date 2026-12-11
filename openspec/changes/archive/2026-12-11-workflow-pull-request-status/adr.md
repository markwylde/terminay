# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (Opus 5.5)
- Change: workflow-pull-request-status

## In-Force ADR Context Reviewed

- openspec/adr/0029-worktree-properties-are-host-owned-typed-facts.md - extensions publish typed pull request and checks facts; Terminay renders them. This change renders the same facts on Home's workflow views.
- openspec/adr/0028-no-polling-without-owner-approval.md - honoured: Home adds no request or poll.
- openspec/adr/0097-workflows-are-checklists-an-agent-drives-and-terminay-never-runs-a-step.md - Home's workflow views stay read-only; the pull request link opens the browser, never changes a workflow.
- openspec/adr/0186-home-collection-pages-share-one-frame-and-view-vocabulary.md - Stack, Columns, and List keep the shared frame; List gains a column rather than its own layout.
- openspec/adr/0106-forge-pull-requests-and-issues-come-from-pull-based-on-demand-forge-sources.md - unaffected; Home does not use forge sources for this.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The workspace inventory gains the pull request's URL, which is already a validated, credential-free worktree property in the renderer.
