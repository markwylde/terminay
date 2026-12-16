## Why

A recorded terminal running a noisy build stalls every terminal and client on its server (#1048). For each recorded event the server reopens the cast, appends, flushes it to disk and closes it, then rewrites the metadata sidecar through the durable-replace primitive, which flushes twice more and renames. That is three `fsync`s, three opens and a rename per PTY chunk, all on the event loop, so the server blocks on the disk once per output chunk. A reproduction test counts 600 `fsync` calls, 600 opens and 200 sidecar renames for 200 output chunks. Terminay Desktop's own recording service has the same per-event durable sidecar rewrite: 200 for 200 chunks.

## What Changes

- Server: the recording storage keeps the descriptor `createRecording` opened for the header, appends every event to it with no flush, and authorizes the cast path only when it opens a descriptor. The descriptor is flushed and closed when the recording finalizes, closed when a write fails, and flushed and closed by `close()` at shutdown.
- Server and Desktop: an active recording's sidecar rewrite runs behind the shared ramp (ADR-0028 decision 5), not once per event. On the server the same ramp run also flushes the cast, bounding what an OS crash can lose to one ramp interval. Finalize and failure write the sidecar at once and dispose the ramp.
- Server and Desktop: listing recordings, and on the server reading one by id, report an active recording's live metadata, so a sidecar up to one ramp interval behind is never shown.
- The first captured input is written to the sidecar at once, not behind the ramp.
- A cast that is deleted, replaced or loses its volume mid-recording ends the recording failed, as the per-event reopen used to.
- Restart recovery (server and Desktop) takes an interrupted recording's event count, size, last dimensions and input flag from its cast, since the sidecar may trail it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `recording`: adds a requirement that recording an event does no disk flush, cast reopen or sidecar rewrite per event, that flushes and sidecar writes run behind the shared ramp, and that finalizing flushes the cast.

## Impact

- `packages/server-core/src/recordingService/storage.ts` (`createRecording`, `append`, new `flushWriter` and `closeWriter`, `delete`, `close`, `recover`), new `castSummary.ts`, `service.ts` (`appendData`, `appendInput`, `finalize`, `markFailed`, `resolveEntry`, listing), `types.ts` (optional `flushWriter` and `closeWriter` on `RecordingStorage`).
- `electron/recording/service.ts` (`appendEvent`, `appendInput`, `finalize`, `markFailed`, `listRecordings`, `recoverInterruptedRecordings`).
- Tests: new `packages/server-core/test/recording-append-io.test.mjs`, and a burst test in `scripts/recording-service.test.mjs`. The main `recording` spec gains the requirement and ADR-0210 is added, in the same pull request.
- No change to the cast or sidecar formats, the protocol, or any client.
