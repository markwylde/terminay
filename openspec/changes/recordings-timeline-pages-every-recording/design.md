## Context

`RecordingService.list()` already filters (search, project, state, input) before slicing and returns the real `total`. `ServerRecordingAdapter.list()` — the authorization boundary every local and remote client goes through — then drops recordings that belong to another server from the *sliced* page and overwrites `total` with the length of what is left. The list limit is capped at 200. The renderer's `useRecordingsLibrary` calls `client.list()` once with no options, filters the result client-side for search, and the replay tab finds its recording by scanning that same first page.

So with more than 200 recordings (or a newer run of another server's recordings in a shared root), the UI cannot see, search, replay or delete the rest.

## Goals / Non-Goals

**Goals:**
- One list contract: filters (including server visibility) before paging; real `total`; stable order.
- A client can find one recording by id regardless of its position.
- The timeline pages ("Load more") and searches on the server.

**Non-Goals:**
- Raising the 200-per-page cap, infinite scroll, or virtualised rows.
- Indexing the recording root; listing still reads the storage listing per request.
- Server-side date/state grouping changes; the timeline still groups by day client-side.

## Decisions

1. **Server visibility is a service-level filter supplied by the adapter.** `RecordingFilter` gains an internal `visibleServerId`; the adapter always sets it from its own `serverId` (never from the request payload, which `asListOptions` does not read) and the service keeps a recording when its `serverId` is null or equal. The adapter then returns the service result untouched. *Boundary:* this keeps the cross-server isolation inside the server's authorization boundary (ADR-0011) while making it happen before the slice. *Alternative:* over-fetch in the adapter and re-slice — rejected; it cannot give a true total without reading everything anyway, and duplicates paging logic.

2. **Stable order, offset pages.** Entries sort by `startedAt` descending, then by `recordingId`, so recordings that start in the same millisecond keep one order between page reads. *Alternative:* keyset paging (`before startedAt/recordingId`) — rejected for now: it adds a cursor to the wire for a drift that only matters when recordings start or are deleted while a user is paging, and Refresh already heals it (see Risks).

3. **Lookup by id through `recordings.list`.** `RecordingListOptions` gains `recordingId`; `RecordingsClient.get(id)` lists with `{ recordingId, limit: 1 }` and returns the item or `undefined`. A newer client may talk to an older server (ADR-0047), which ignores the unknown filter and answers with its newest recording: when the one item returned is not the one asked for, `get` falls back to reading pages of 200 until it finds the id or runs out. *Alternative:* a new `recordings.get` operation — rejected; it would add an operation, a policy entry and protocol surface for what a filter on an already read-scoped query does. Authorization is unchanged: the same project and server checks apply.

4. **Search matches the folder's name, not its path.** Server search matches title, project name, note, start date and the working folder's *name* (`cwdLabel`, the basename clients already see), never the full `cwd`. *Boundary:* a read-scoped remote client could otherwise probe the host's paths through search, crossing the path-redaction boundary of "Recording security and privacy". *Alternative:* keep client-side search over loaded rows — rejected; it cannot reach recordings that are not loaded, which is the bug.

5. **Timeline pages in the renderer hook.** `useRecordingsLibrary` keeps a `shownCount` (multiple of the 200 page size). A read fetches pages from offset 0 until it has `shownCount` items or the server's total is reached; **Load more** reads the next page only and appends it, skipping ids already shown. The query is sent to the server as `search` (debounced 250 ms) and resets `shownCount` to one page. Load more stops when a page comes back short, as well as when the shown count reaches the total, so a recording added while paging cannot leave it offered forever. A deletion that commits after its Undo lowers the shown total at once. While a search is typed but not yet sent, the timeline counts as loading, so clearing a search never flashes "No recordings yet". *Alternative:* a separate paging store outside the hook — rejected; the hook already owns reads, errors and held removals.

   The timeline's existing 30 s on-screen re-read predates this change (it is how "Timeline shows the server's current recordings" is met) and this change does not alter its approval under ADR-0028. It must not grow: each tick still makes one request, re-reading the newest page and keeping older loaded pages, deduplicated by id. Only a person's Refresh re-reads every shown page.

6. **One Load more, in the shared pane.** `SharedRecordingsLibraryPane` (page and sidebar layouts) and `RecordingsCompactPage` take a `paging` value and draw a design-system `Button` "Load more" inside `Actions` below the last day, as Forge lists do. The header count and the search count read the server's total. On a phone, Load more shows whatever the selected tab holds; the Today, This week and Problems tabs count the recordings loaded so far. *Alternative:* infinite scroll — rejected; the design system's lists page with an explicit Load more (Forge).

7. **Bounded client cache.** `RecordingsClient` keeps at most 32 list results, dropping the oldest, so a long session of searches and pages cannot grow it without end.

## Risks / Trade-offs

- [Server search matches title, project, cwd, note and date, not the shell name the client-side filter also matched] → The spec already names title, project, cwd and date; the shell name was never part of the contract.
- [Refresh with many pages shown makes several reads] → Bounded by what the user chose to load; each read is one page of at most 200.
- [A recording deleted while paging shifts later pages up by one, so Load more can skip one; a recording added shifts them down, and Load more drops the duplicate] → Load more ends on a short page; Refresh re-reads every shown page and heals either.
- [Each list call walks the recording root synchronously; a Refresh with many pages shown walks it once per page] → Only a person's Refresh reads more than one page; the periodic re-read stays at one.
- [A failed Load more is retried by the banner's Try again, which refreshes what is shown rather than reading the next page] → The rows stay; Load more is still offered for the next page.

## Migration Plan

No data migration. Older clients that ignore `total` keep getting the newest page; they also now see a correct first page when another server's recordings share the root.

## Open Questions

None.
