# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (for Mark Wylde)
- Change: docs-only-changes-skip-heavy-ci

## In-Force ADR Context Reviewed

Depth of review: I screened every ADR by title and read the CI ones in full.

- openspec/adr/0010-provider-portable-parallel-pull-request-ci.md: the confidence-gate scope. This change narrows it for docs-only changes, and ADR-0170 supersedes it in part.
- openspec/adr/0036-five-minute-ci-budget-with-parallel-gates-and-eighteen-shards.md: the job layout, eighteen shards, and two jobs that together cover `test:ci`. Superseded in part by ADR-0170 for docs-only scope only. The layout for code changes is unchanged, and the new tests join `smoke` so the coverage contract still holds.
- openspec/adr/0122-ci-download-caches-can-live-in-daemon-owned-volumes.md: the new jobs run no `npm ci` and archive no cache.
- openspec/adr/0123-ci-execution-budget-excludes-runner-queueing.md (with 0121 in part): readiness means every required check is successful or legitimately skipped, and skipped heavy jobs meet that. The `changes` hop adds seconds of execution to the critical path, and its queueing is excluded.

## Repository-Level ADRs Created

- openspec/adr/0170-docs-only-changes-run-only-the-specification-checks.md: on a change that touches only root Markdown, or Markdown, YAML and images under `openspec/` or `docs/`, every job except the specification checks is skipped by a job condition. A docs-only push to `main` skips them only after a green commit, and the pull-request trigger never filters by path.

## Notes

The index in openspec/adr/README.md gains the ADR-0170 row and marks 0010 and 0036 superseded in part. It also gains the missing 0168 row.
