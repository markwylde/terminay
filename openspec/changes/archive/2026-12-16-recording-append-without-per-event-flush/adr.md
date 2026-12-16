# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (agent), for markwylde
- Change: recording-append-without-per-event-flush

## In-Force ADR Context Reviewed

- openspec/adr/0044-output-path-work-is-proportional-to-the-output-event.md - per-output-event work must be proportional to the event's bytes; a file write or serialisation costlier than that goes through the shared ramp. The per-event `fsync`s and sidecar rewrite broke this.
- openspec/adr/0028-no-polling-without-owner-approval.md - decision 5's shared ramp schedules the flush and sidecar write; decision 6 requires the ramp to end with its recording. No periodic timer is added.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - the sidecar keeps the durable-replace primitive; its consequence that writers saving on every output event have to batch is what this change does.
- openspec/adr/0020-per-operation-canonical-roots.md - path canonicalization per operation is costly under endpoint security; appending to a held descriptor no longer resolves the cast path per event, and a newly opened descriptor is still authorized.
- openspec/adr/0150-storage-failures-are-classified-at-the-dispatcher-from-the-error-cause-chain.md - write and flush failures keep `storage_failed` with the original error as `cause`.

## Repository-Level ADRs Created

- openspec/adr/0210-a-recording-cast-is-flushed-when-it-ends-not-per-event.md - a recording's events reach stable storage behind the shared ramp and when the recording ends, not per event; an OS crash may lose the unflushed tail.

## Notes

The cast is append-only user data, not a Terminay state file, so ADR-0088's replace primitive never applied to it; ADR-0210 records the durability it does get.
