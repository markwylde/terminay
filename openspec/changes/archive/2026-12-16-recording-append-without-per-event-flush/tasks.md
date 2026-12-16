## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/recording-append-io.test.mjs`: start a recording, append 200 output chunks while counting `fsyncSync`, `openSync` (of the cast), `renameSync` and `realpathSync` through `syncBuiltinESMExports`, assert they are bounded by the ramp rather than the chunk count, then stop and assert every event and the final sidecar. Build with `npx turbo run build --filter=@terminay/server-core...`, run with `node --test --test-force-exit --test-timeout=120000` on unchanged code. Verified by the recorded failure: 600 fsyncs for 200 chunks (`{"fsyncSync":600,"openSync":600,"renameSync":200}`).
- [x] 1.2 Add a burst test to `scripts/recording-service.test.mjs` that counts Desktop sidecar writes through the `writeMetadataAtomically` seam. Run it with `npm run test:recording-service` on unchanged code. Verified by the recorded failure: 200 sidecar writes for 200 chunks.

## 2. Fix

- [x] 2.1 `NodeRecordingStorage.createRecording` keeps the header descriptor; `append` writes to the held descriptor without `fsync`, authorizing the path only when it opens one; a write error closes it and throws `storage_failed` with its cause. Verified by 1.1 (no cast open, bounded `realpathSync`) and 3.3.
- [x] 2.2 Add optional `RecordingStorage.flushWriter` and `closeWriter`; `delete` drops a held descriptor; `close()` flushes and closes all. Verified by 1.1's assertion that stop flushes, and the existing recording suites.
- [x] 2.3 Give each active server recording a `createRampSchedule` (unref'd timers) whose run flushes the cast and writes the sidecar; recorded events and record-nothing input request it; `finalize` and `markFailed` dispose it, close the writer, then write the sidecar at once; a flush failure in `finalize` marks the recording failed. Verified by 1.1, 3.1 and 3.2.
- [x] 2.4 `filteredEntries` and `resolveEntry` report an active recording's in-memory metadata. Verified by 3.2.
- [x] 2.5 Desktop `TerminalRecordingService`: the same ramp for the sidecar in `appendEvent`, disposed in `finalize` and `markFailed`; `listRecordings` reports live metadata. Verified by 1.2 passing and the rest of `npm run test:recording-service`.
- [x] 2.6 `flushWriter` and `closeWriter` fail when the descriptor is no longer the file at the cast path; `finalize` disposes the ramp before its final appends; the first captured input writes the sidecar at once (server and Desktop). Verified by 3.5 and 3.6.
- [x] 2.7 Add `summarizeCastSync` and use it in server `recover` and Desktop `recoverInterruptedRecordings` for casts still marked `recording`. Verified by 3.7.

## 3. Tests

- [x] 3.1 Input, resize and marker events cause no flush or sidecar replace. Verified by the test passing.
- [x] 3.2 After a burst the sidecar catches up at the end of the ramp interval; the list and `getRecording` report live counts; nothing rewrites the sidecar after stop. Verified by the test passing.
- [x] 3.3 A failed cast write closes the descriptor, marks the recording failed in state and sidecar, and later events write nothing. Verified by the test passing.
- [x] 3.4 Tag the tests `// @covers recording: A recorded event is written without a disk flush` (3.3 and 3.5 also cover `Recording failure does not affect the PTY`, 3.7 `Storage safety and recovery`). Verified by `node scripts/spec-coverage.mjs`.
- [x] 3.5 A cast flush that fails at stop, and a cast removed mid-recording, end the recording failed; the stop and failure assertions check the cast's own descriptor. Verified by the tests passing.
- [x] 3.6 The first captured input reaches the sidecar while the ramp holds writes (server and Desktop); Desktop's sidecar catches up and is not written after finalize. Verified by the tests passing.
- [x] 3.7 A restart after an abandoned recording reports the cast's event count, size, dimensions and input flag (server and Desktop). Verified by the tests passing.

## 4. Spec sync and checks

- [x] 4.1 Add the requirement to `openspec/specs/recording/spec.md` and ADR-0210 to the ADR index in this pull request. Verified by `node scripts/spec-coverage.mjs` passing.
- [x] 4.2 `npm run lint`, `npx tsc -p tsconfig.json --noEmit` and `npm run typecheck --workspace @terminay/server-core`, the bounded server-core suite, `npm run test:recording-service`, `openspec validate recording-append-without-per-event-flush --strict`, and `openspec validate --all` reporting no failure in this change or `recording`. Verified by each passing.
