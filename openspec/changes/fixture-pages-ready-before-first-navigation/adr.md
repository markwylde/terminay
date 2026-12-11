# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (agent)
- Change: fixture-pages-ready-before-first-navigation

## In-Force ADR Context Reviewed

- openspec/adr/0036-five-minute-ci-budget-with-parallel-gates-and-eighteen-shards.md - the five-minute run and eighteen test-level shards. The compile moves from a test's first navigation into its starting hook, so shard time is about unchanged; the new readiness test is tagged `@heavy` so the shard planner weights it, and it throttles only its own browser rather than loading the runner.
- openspec/adr/0123-ci-execution-budget-excludes-runner-queueing.md - the budget counts execution only; this change adds no job and no queueing.
- The requirement "Warm browser-fixture dependency cache" in `pull-request-ci` is kept: global setup still commits the dependency optimizer, starting its fixture with no pages.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Readiness is a compile walk over the dev server rather than a production build of the fixtures; see design.md decision 1.
