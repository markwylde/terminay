# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (agent)
- Change: reset-identity-runs-as-the-account

## In-Force ADR Context Reviewed

- openspec/adr/0184-the-cli-reads-a-system-install-under-a-relocatable-root.md - `reset-identity` changes service state, so it already refuses an environment-relocated system root. The drop decides "root" the same way, by real or effective uid.
- openspec/adr/0148-host-packages-are-installed-only-by-a-root-helper-with-a-fixed-command-line.md - root work on behalf of the service stays narrow and fixed. This change removes root from a step that does not need it, and keeps root only for the fixed `chown -R <account>:<account>` that install already runs.
- openspec/adr/0062-a-server-upgrades-itself-to-its-own-channels-newest-signed-release.md - for contrast: upgrades run as a root oneshot helper (`terminay daemon upgrade --system`) that installs versions and restarts the unit, and never runs a server sub-command on the data root. Nothing here changes that.
- openspec/adr/0116-a-session-holder-takes-new-sessions-only-while-its-environment-is-healthy.md - governs the standalone systemd smoke that scenario D joins. D reuses its harness, its install path and its bounds, and changes nothing about scenarios A–C.

## Repository-Level ADRs Created

- None. Running the server's own sub-command as its run-as account follows the rule the pairing commands already follow, so this change makes no new durable decision.

## Notes

The drop uses the spawn's uid and gid instead of `sudo -u`, so the data-root environment survives and no sudo policy is needed. This is a local implementation choice, recorded in design.md.
