# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: DeepSeek (agent), per the workflow's proposal step
- Change: hermetic-cli-tests

## In-Force ADR Context Reviewed

- openspec/adr/0062-a-server-upgrades-itself-to-its-own-channels-newest-signed-release.md - the system-scope upgrade path the relocated root is read beside; the override does not change what systemd drives.
- openspec/adr/0148-host-packages-are-installed-only-by-a-root-helper-with-a-fixed-command-line.md - root helpers run a fixed command line; the override is ignored as root precisely so it cannot steer such a helper at a tree the caller does not control.
- openspec/adr/0162-a-server-ui-reads-the-clipboard-only-for-a-paste-the-host-saw.md - representative of the in-force set's habit of naming which environment- or host-provided value a boundary trusts; no ADR in force fixes the CLI's install root or its test seams.
- openspec/adr/0171-docs-only-changes-run-only-the-specification-checks.md - the in-force CI gate; a change that touches code runs the full gated set, which is why the CLI suite must be green on an installed host.
- None of the in-force ADRs constrains where the CLI's system root is read from, so no prior decision is revisited or superseded.

## Repository-Level ADRs Created

- openspec/adr/0184-the-cli-reads-a-system-install-under-a-relocatable-root.md - the system-scope root is resolved from an explicit option, then `TERMINAY_SYSTEM_ROOT` when it is absolute and the effective user is not root, then `/`; it selects what the CLI reads and never what it may do as root.

## Notes

The in-force ADR set was walked via the `Supersedes:` links; 0184 supersedes none and is superseded by none.
