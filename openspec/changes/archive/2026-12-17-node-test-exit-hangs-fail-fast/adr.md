# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-17
- Reviewer: Claude (issue #1297)
- Change: node-test-exit-hangs-fail-fast

## In-Force ADR Context Reviewed

- openspec/adr/0080-extension-installer-is-built-from-npm-libraries.md - keeps the pinned Node 24.15.0 baseline whose exit path deadlocks; this change works around it rather than moving the pin.
- openspec/adr/0171-docs-only-changes-run-only-the-specification-checks.md - the Workspace tests job still runs on every code change; no change to job gating.
- openspec/adr/0028-no-polling-without-owner-approval.md - the watchdog learns of exit from a pipe EOF and uses only a one-shot deadline, so it introduces no poll.
- openspec/adr/0123-ci-execution-budget-excludes-runner-queueing.md - a 10-minute hang costs the execution budget it measures; failing in about 30 s keeps the cost bounded.
- openspec/adr/0214-every-change-validates-every-active-openspec-change.md - this change must validate with `openspec validate --all`.

## Repository-Level ADRs Created

- openspec/adr/0215-test-file-processes-that-hang-while-exiting-are-killed-by-an-out-of-process-watchdog.md - test-file processes are watched from outside once they begin to exit, and are killed with thread diagnostics after 30 s.

## Notes

- Evidence: openspec/adr/evidence/node-exit-maglev-deadlock.md.
