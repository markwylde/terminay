# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (agent)
- Change: every-script-test-runs-in-ci

## In-Force ADR Context Reviewed

- openspec/adr/README.md - how durable decisions are recorded; this change adds a CI contract, not an architectural decision.
- openspec/specs/pull-request-ci/spec.md - "Independent verification runs in separate jobs", "Five-minute run budget" and "Docs-only changes skip the heavy jobs" constrain the new jobs: they are separate, gated by the change detector, and bounded.

## Repository-Level ADRs Created

- None: no major durable architectural decision is introduced. The reachability rule is a CI contract recorded in the `pull-request-ci` spec.

## Notes

Guards for the CI supply-chain boundary and the Electron privileged-IPC boundary are made to run again; neither boundary moves.
