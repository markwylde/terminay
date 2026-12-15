# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-15
- Reviewer: Claude (with Mark Wylde)
- Change: daemon-install-download-safety

## In-Force ADR Context Reviewed

- openspec/adr/0016-self-contained-server-archives-and-release-channels.md - signed archives and side-by-side install; unchanged (its decision 3 on channels is superseded by 0110)
- openspec/adr/0110-three-release-tracks-and-a-canary-that-is-signed-but-not-notarized.md - Nightly (`main`) and Canary (`canary`) rolling channels whose asset names stay fixed across builds; unchanged, and the reason a partial file needs a validator
- openspec/adr/0062-a-server-upgrades-itself-to-its-own-channels-newest-signed-release.md - upgrade's staging and failure handling; unchanged
- openspec/adr/0117-installing-a-channels-latest-build-may-move-backwards-only-on-explicit-request.md - what install resolves; unchanged

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

- Resume with `If-Range` and discard-on-exit are tactical fixes inside the CLI's download module, recorded in design.md.
