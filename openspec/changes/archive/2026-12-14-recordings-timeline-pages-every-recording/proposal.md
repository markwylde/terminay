## Why

With "record new terminals" on, a server soon holds more than 200 recordings, and the Recordings timeline then shows only the newest 200: recording 201 and older cannot be found, searched, replayed or deleted, and their files pile up unseen (issue #1046). Underneath, the server's list operation filters out other servers' recordings *after* it has cut the page, and reports `total` as the length of that filtered page, so no client can tell there is more; the timeline asks once, with no paging, and searches only what it was given.

## What Changes

- `recordings.list` applies every filter, including which server's recordings a client may see, before it pages, and reports the real number of matching recordings as `total`. Pages are in a stable order, so reading them one after another reaches each recording once.
- `recordings.list` accepts a `recordingId` filter, and the shared `RecordingsClient` gains `get(recordingId)`, so a replay tab finds its recording wherever it sits in the timeline rather than only among the newest 200.
- The Recordings timeline (Home › Recordings on a wide window and on a phone, and the Recordings window) reads one page at a time and offers **Load more** below the last day while the server holds more. Refreshing re-reads as many recordings as are on show.
- Searching the timeline asks the server, so a recording matches wherever it sits, not only among those already loaded. The server matches the working folder by the name the timeline shows for it, never by its full path on the host. The count reads the server's total.
- The timeline's existing on-screen re-read stays one request per tick: it re-reads the newest page and keeps the older pages already loaded.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `recording`: adds "Recording list pages through every recording" (filters before paging, real total, stable order, lookup by id) and "Timeline pages through every recording" (Load more, server-side search, refresh, totals on a wide window, a phone and the Recordings window).

## Impact

- `packages/server-core/src/recordingService/` (`service.ts`, `adapter.ts`, `types.ts`): filter before slicing, real total, stable order, `recordingId` filter.
- `packages/client-core/src/recordings.ts`: `recordingId` list option, `get()`.
- `src/components/RecordingsWindow.tsx`, `src/shared/SharedRecordingsLibraryPane.tsx`, `src/shared/RecordingsCompactPage.tsx`: paged loading, server-side search, Load more.
- Tests: `packages/server-core/test/recording-adapter.test.mjs`, `packages/server-core/test/recordings-client.test.mjs` (where `RecordingsClient` is tested), `e2e/recordings.spec.ts`.
- No protocol operation is added and no wire field is removed; older clients that ignore `total` keep working, and a newer client falls back to reading pages when an older server ignores the `recordingId` filter.
