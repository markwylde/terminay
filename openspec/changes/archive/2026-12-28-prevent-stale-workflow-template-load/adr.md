# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-28
- Reviewer: Codex
- Change: prevent-stale-workflow-template-load

## In-Force ADR Context Reviewed

- [ADR-0088](../../../adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md) governs durable replacement of workflow template state. The repository still advances its revision after the backend commit.
- [ADR-0098](../../../adr/0098-project-reach-may-curate-workflow-templates-behind-an-asking-group.md) governs project reach for server-wide templates. Authorization stays with the server's command entry points.
- [ADR-0150](../../../adr/0150-storage-failures-are-classified-at-the-dispatcher-from-the-error-cause-chain.md) governs storage failure classification. The repository propagates the original backend error.
- [ADR-0173](../../../adr/0173-a-failed-read-is-not-corrupt-state.md) supersedes the read-error portion of ADR-0088. Backend read failures still propagate.

## Repository-Level ADRs Created

No new durable architectural decision is needed. The cache initialization follows the existing server repository and durable storage boundaries.
