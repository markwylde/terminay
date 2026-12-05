# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (Opus 5.5)
- Change: gh-login-after-startup

## In-Force ADR Context Reviewed

- openspec/adr/0063-a-forge-extension-may-ask-the-forge-cli-for-a-token-once-never-per-refresh.md - `gh auth token` runs once per host until rejection or a `hosts.yml` change seen by a watch; this change keeps those bounds and makes the watch reliable.
- openspec/adr/0021-measure-background-cost-in-spawns-not-parent-syscalls.md - re-reading `hosts.yml` without a watch is a read, not a spawn.
- openspec/adr/0028-no-polling-without-owner-approval.md - with no live watch the store reads when asked ("fresh when asked"); no new poll or wake-up is added.
- openspec/adr/0106-forge-pull-requests-and-issues-come-from-pull-based-on-demand-forge-sources.md - account lookups stay on demand; the viewer cache is keyed by token.
- openspec/adr/0165-a-forge-credential-goes-only-to-a-host-the-user-configured.md - enterprise token eligibility still comes from the current `hosts.yml` and `GH_HOST`.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Watch-before-read and not caching a failed read follow the pattern
`terminay-gitea` already uses, inside ADR-0063 and ADR-0028.
