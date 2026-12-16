# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-12
- Reviewer: Claude (agent)
- Change: fast-stable-covered-tests

## In-Force ADR Context Reviewed

- openspec/adr/README.md: how durable decisions are recorded.
- openspec/specs/pull-request-ci/spec.md: "Five-minute run budget", "Balanced E2E shards", "Reusable revision-matched verification artifacts" and "Independent verification runs in separate jobs" constrain the restructuring.
- openspec/adr/0174 (UI review in CI): the UI review job keeps its isolation.

## Repository-Level ADRs Created

- None. Retries off, budget-sized shards and requirement tags are CI contracts recorded in the `pull-request-ci` spec.

## Notes

No architectural or security boundary moves.
