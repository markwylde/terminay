# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (agent)
- Change: recording-root-leaves-foreign-json

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - the trust-boundary model. The recording service writes only inside retained recording roots; this change narrows it further to the recordings' own files, so no boundary moves.
- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md (superseded in part by ADR-0018/0047) - the server owns recordings. The server-core storage gets the same rule as the Desktop service, so both owners agree.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - sidecars are still replaced atomically; the change only stops replacing files that are not sidecars.
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - a `.json` that cannot be read or parsed is still skipped, never rewritten.
- openspec/adr/0044-output-path-work-is-proportional-to-the-output-event.md - the terminal output path. Untouched: the change is in startup recovery and listing, not in capture.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. It narrows which files the existing Desktop recording service reads and rewrites.

## Notes

Sidecar recognition is local to `electron/recording/service.ts` and `packages/server-core/src/recordingService/storage.ts`; see design.md decision 1.
