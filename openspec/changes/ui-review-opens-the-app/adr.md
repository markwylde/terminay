# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude Code
- Change: ui-review-opens-the-app

## In-Force ADR Context Reviewed

- 0157 UI changes are reviewed against the rules by a read-only model: superseded in part. The review no longer avoids the built app, and its token boundary changes.
- 0171 docs-only changes run only the specification checks: the new job is gated the same way.
- 0010 provider-portable parallel pull-request CI: the job runs on Gitea beside the E2E shards.

## Repository-Level ADRs Created

- openspec/adr/0174-the-ui-review-looks-at-the-running-app.md - the review drives the built app, and the token stays in a container of its own

## Notes

Highest number in use before this change: 0173.
