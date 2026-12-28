# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-28
- Reviewer: Codex
- Change: prevent-duplicate-scheduled-starts

## In-Force ADR Context Reviewed

The ADR inventory and Supersedes fields were inspected before design; highest sequence in use is 0242. Relevant in-force context:

- openspec/adr/0207-the-run-controller-owns-the-schedule-no-overlap-rule.md — the controller owns live overlap truth and failure must not strand it.
- openspec/adr/0080-extension-installer-is-built-from-npm-libraries.md — current toolchain context superseding ADR-0078.
- openspec/adr/0214-every-change-validates-every-active-openspec-change.md — validate all active changes; job selection is superseded in part by ADR-0225.
- openspec/adr/0215-test-file-processes-that-hang-while-exiting-are-killed-by-an-out-of-process-watchdog.md — bounded tests and appropriate test runner.
- openspec/adr/0225-nothing-caps-a-width.md — no visual or width changes in scope.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Per-start admission bookkeeping is a tactical implementation of ADR-0207. No accepted ADR is modified or superseded. The scheduler continues to delegate; no new persistence, protocol or security boundary is introduced.
