# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-15
- Reviewer: Claude (Opus 5.5)
- Change: upgrade-rolls-back-from-any-failure-after-stop

## In-Force ADR Context Reviewed

- openspec/adr/0062-a-server-upgrades-itself-to-its-own-channels-newest-signed-release.md - a server runs its own release's upgrader, so the fix applies from the first upgrade run by a release carrying it.
- openspec/adr/0116-a-session-holder-takes-new-sessions-only-while-its-environment-is-healthy.md - the unit changes only between stop and start and is restored on rollback; the previous release is never started under the new unit.
- openspec/adr/0125-a-server-upgrade-attempt-is-owned-by-the-server-and-ended-by-the-upgraders-record.md - every mutating run records exactly one ending, free of paths and accounts.
- openspec/adr/0194-the-server-owns-a-delegated-cgroup-and-terminals-run-below-it.md - the pre-stop unit-safety repair is kept on rollback.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The `daemon-cli` contract already required rollback on an upgrade failure; this change makes the implementation honour it between the stop and the start, inside the existing ADR-0116 and ADR-0125 constraints.
