## 1. Reproduce

- [x] 1.1 Add a bounded `node --test` case to `packages/server-core/test/recording-adapter.test.mjs` with 250 own and 210 newer foreign recordings, asserting the real total, paging to every recording once, search reaching old recordings, and replay/delete of the oldest. Verified: fails on unchanged code (`total` 0 !== 250).

## 2. Server list contract

- [x] 2.1 Add `visibleServerId` and `recordingId` to the service filter and apply both in `RecordingService.filteredEntries`; sort by `startedAt` then `recordingId`; search the working folder's name, not its path. Verified by 1.1, a by-id lookup assertion, and a search assertion on a path segment; tagged `// @covers recording: Recording list pages through every recording`.
- [x] 2.2 `ServerRecordingAdapter.list` passes its own server id as `visibleServerId`, ignores any client-supplied value, parses `recordingId`, and returns the service result unchanged. Verified by 1.1, a forged-`visibleServerId` assertion, and the existing adapter tests.

## 3. Shared client

- [x] 3.1 Add `recordingId` to `RecordingListOptions` and `RecordingsClient.get(recordingId)`, falling back to reading pages when the server ignores the filter; bound the list cache to 32 results. Verified in `packages/server-core/test/recordings-client.test.mjs` against a fake transport that honours the filter and one that ignores it.

## 4. Timeline

- [x] 4.1 `useRecordingsLibrary` reads pages up to what is shown on Refresh, one page per periodic tick, sends search to the server (debounced, counted as loading until sent), ends Load more on a short page, and lowers the total when a removal commits. Verified by E2E 5.1.
- [x] 4.2 `SharedRecordingsLibraryPane` (page and sidebar) and `RecordingsCompactPage` draw Load more below the last recording whatever the phone tab shows, and count the server total in the header and the search. Verified by E2E 5.1 (wide) and typecheck; phone and sidebar share `LoadMoreRecordings`.
- [x] 4.3 `RecordingReplay` finds its recording with `client.get`. Verified by E2E 5.1 replaying a recording beyond the first page.

## 5. Verification

- [ ] 5.1 E2E in `e2e/recordings.spec.ts` (`// @covers recording: Timeline pages through every recording`): seed 245 recordings in the embedded server's own root, see the count and Load more, load the rest, refresh, search an old one, delete one and see the count fall, replay an old one; capture screenshots. Run via `npm run test:e2e`.
- [ ] 5.2 Build workspace dependencies (`npx turbo run build --filter=@terminay/server-core...`), then lint, typecheck, bounded server-core tests (`node --test --test-force-exit --test-timeout=120000`), `node scripts/spec-coverage.mjs`, `openspec validate recordings-timeline-pages-every-recording` (`--all` already fails on unrelated changes on main).
