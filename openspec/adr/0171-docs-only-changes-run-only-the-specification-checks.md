# ADR-0171: Docs-only changes run only the specification checks

Status: accepted, supersedes ADR-0010 and ADR-0036 in part
Supersedes: ADR-0010, ADR-0036
Date: 2026-12-04

## Context

ADR-0010 made pull-request CI a merge-confidence gate. ADR-0036 restated it and set its job layout, and every change runs that full set. For a change that touches only specifications or documentation, most of the set cannot be affected. The E2E image and shards, packaging, glibc floor, systemd restart, container and bot images, real WebRTC and the MCP CLI checks all build or run code that such a change does not touch. Running them anyway costs runner time, and their flakes block merges that carry no risk to them. #810, a docs-only change, went red twice on the systemd restart job.

## Decision

The gate's scope depends on what a change touches. A first job compares the change with its base. A change is docs-only when every changed path is either a Markdown file at the repository root, or a Markdown, YAML, PNG or SVG file under `openspec/` or `docs/` other than the `docs/operations/` runbooks that tests read. On a docs-only change every other job is skipped by a job-level condition, so its check reports skipped rather than missing. A small specification-checks job runs on every change. It validates the main specifications and the changes the change adds, and runs the build-free repository tests that read specs and docs.

The change counts as code when the comparison cannot be made. A docs-only push to `main` also counts as code unless the newest earlier commit with CI statuses is green and everything since it is docs-only, because a cancelled run would otherwise leave an earlier code push unverified. The pull-request trigger never filters by path.

The allow-list stays that narrow. Markdown elsewhere, and code kept as evidence under `openspec/`, count as code. A contract test fails if a job loses the gate or the allow-list grows. The rest of ADR-0010 and ADR-0036 stays in force for code changes.

## Consequences

- A docs-only pull request is ready in minutes and cannot fail on unrelated flaky jobs.
- A bug that only a heavy job would catch and that a docs-only change could cause goes uncaught until the next code change. The allow-list is limited to files no build, image or application reads to keep that risk small.
- Every new CI job must take the gate, or be deliberately added to the always-run set and the contract test.
- Readiness still requires every reported check to be successful or skipped (ADR-0121, ADR-0123).
