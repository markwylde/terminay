# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (Opus 5.5)
- Change: ci-validates-every-change

## In-Force ADR Context Reviewed

- openspec/adr/0171-docs-only-changes-run-only-the-specification-checks.md - a docs-only change runs only the specification checks, which validate only the changes a change adds. Both parts are superseded by ADR-0214; the docs-only classification and gate stay.
- openspec/adr/0036-five-minute-ci-budget-with-parallel-gates-and-eighteen-shards.md - the new job is independent, starts at once and has a five-minute limit, so it does not lengthen the critical path.
- openspec/adr/0121-ci-readiness-is-measured-from-original-creation.md, openspec/adr/0123-ci-execution-budget-excludes-runner-queueing.md - readiness still requires every reported check to succeed or be skipped; the new check is one more.

## Repository-Level ADRs Created

- openspec/adr/0214-every-change-validates-every-active-openspec-change.md

## Notes

ADR-0171 is not edited; only its index row records the partial supersession.
