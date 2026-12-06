# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: Claude (Opus 5.5)
- Change: real-mcp-compat-cleanup-tolerates-late-writers

## In-Force ADR Context Reviewed

- openspec/adr/0025-agent-sessions-come-from-a-machine-wide-detection-library.md - supersedes ADR-0014; this change does not touch session detection or provider conformance, only the compatibility test's cleanup.
- openspec/adr/0121-ci-readiness-is-measured-from-original-creation.md - complete coverage continues; the compatibility job keeps all its assertions.
- openspec/adr/0122-ci-download-caches-can-live-in-daemon-owned-volumes.md - unaffected.
- openspec/adr/0123-ci-execution-budget-excludes-runner-queueing.md - the new unit suite takes seconds and joins the existing smoke gate.
- openspec/adr/0171-docs-only-changes-run-only-the-specification-checks.md - unaffected; this is a code change.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Test-harness reliability fix confined to CI scripts.
