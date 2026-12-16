# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (agent), for markwylde
- Change: install-keeps-active-release

## In-Force ADR Context Reviewed

- openspec/adr/0016-self-contained-server-archives-and-release-channels.md - versions installed side by side behind an atomically switched `current`; this change enforces that commitment on reinstall.
- openspec/adr/0110-three-release-tracks-and-a-canary-that-is-signed-but-not-notarized.md - partly supersedes 0016; the `main` and `canary` rolling tracks are where a same-revision reinstall happens.
- openspec/adr/0062-a-server-upgrades-itself-to-its-own-channels-newest-signed-release.md - rolling upgrades may resolve to the running revision, the case that triggered #1076.
- openspec/adr/0117-installing-a-channels-latest-build-may-move-backwards-only-on-explicit-request.md - install-latest shares the install path; unaffected.
- openspec/adr/0119-a-standalone-server-names-its-installations-stable-pointer.md - relies on immutable `versions/<release>` behind `current`.
- openspec/adr/0125-a-server-upgrade-attempt-is-owned-by-the-server-and-ended-by-the-upgraders-record.md - upgrade record and rollback paths unchanged.
- openspec/adr/0189-a-damaged-holder-runtime-in-use-is-replaced-beside-it.md - precedent for never deleting a runtime in use; consistent with moving a damaged copy aside rather than deleting it in place.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change narrows `installArchive` to honour the existing immutability promise in `layout.ts` and the `Install layout` requirement; it does not set a new architectural direction.
