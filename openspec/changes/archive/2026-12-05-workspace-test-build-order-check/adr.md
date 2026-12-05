# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (for Mark Wylde)
- Change: workspace-test-build-order-check

## In-Force ADR Context Reviewed

- openspec/adr/0036-five-minute-ci-budget-with-parallel-gates-and-eighteen-shards.md - "Build, lint, and unit tests" and "Workspace tests" run in parallel; the check therefore runs at the start of the workspace-tests command, not in the other job, and adds seconds, not a build.
- openspec/adr/0171-docs-only-changes-run-only-the-specification-checks.md - docs-only gate; the workflow file is unchanged, so its contract test is unaffected.
- openspec/adr/0121-ci-readiness-is-measured-from-original-creation.md, openspec/adr/0123-ci-execution-budget-excludes-runner-queueing.md - budget accounting; the check costs about a second.
- Every other ADR up to 0180 was screened by title: none governs turbo task ordering or test imports.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The rule (a test task waits for every build output its tests import) is a CI contract and lives in the `pull-request-ci` spec.
