# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (for markwylde)
- Change: github-token-stays-on-github

## In-Force ADR Context Reviewed

- openspec/adr/0165-a-forge-credential-goes-only-to-a-host-the-user-configured.md - an ambient credential goes only to the hosts it is meant for; this change applies that rule to the CLI's `GITHUB_TOKEN`.
- openspec/adr/0016-self-contained-server-archives-and-release-channels.md - the CLI downloads signed archives from GitHub releases; which archives and how they are verified is unchanged.
- openspec/adr/0062-a-server-upgrades-itself-to-its-own-channels-newest-signed-release.md - upgrades resolve and download the same releases; unchanged apart from the header.
- openspec/adr/0110-three-release-tracks-and-a-canary-that-is-signed-but-not-notarized.md - release tracks resolved through the same client; unchanged.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Not following a redirect with the token is the CLI's own case of ADR-0165: the
redirect target is chosen by the server, not configured by the user.
