# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Change: finish-quit-after-update-install-failure

## In-Force ADR Context Reviewed

- openspec/adr/0027-desktop-updates-in-place-from-github-release-metadata.md - the in-place updater and native signature verification remain the privileged host's responsibility.
- openspec/adr/0110-three-release-tracks-and-a-canary-that-is-signed-but-not-notarized.md - rejected native payloads do not get an alternate manual download offer.
- openspec/adr/0117-installing-a-channels-latest-build-may-move-backwards-only-on-explicit-request.md - the explicitly confirmed install uses the same final quit handoff.
- openspec/adr/0086-a-windows-pipe-admits-only-the-users-principals-and-a-peer-that-proves-the-credential.md - update failures use the existing shutdown and holder paths.

## Repository-Level ADRs Created

- None. The change bounds a handoff in the existing architecture.
