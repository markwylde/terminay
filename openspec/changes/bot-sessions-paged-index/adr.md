# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-12
- Reviewer: Claude (agent)
- Change: bot-sessions-paged-index

## In-Force ADR Context Reviewed

- openspec/adr/0002-sqlite-state-repository.md - the index uses `node:sqlite` in WAL with `synchronous=FULL`, as the server state repository does.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - a bundle meets older and newer servers, so the paged query is a new capability and the old query stays.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - session files keep their durable replacement and `bot-sessions` recovery kind; the index is derived and never the only copy.
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - runtime session lists stay bounded and cursor-paged; they now page in the index.
- openspec/adr/0144-stored-bot-transcript-updates-carry-the-server-receive-time.md - search still ignores the top-level `receivedAt`.
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - retention bounds are unchanged; remember sessions keep their own bound.
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - an index that cannot be opened for a reason other than corruption fails the store; only SQLite corruption sets it aside.

## Repository-Level ADRs Created

- openspec/adr/0200-bot-sessions-are-listed-through-a-derived-sqlite-index.md

## Notes

None.
