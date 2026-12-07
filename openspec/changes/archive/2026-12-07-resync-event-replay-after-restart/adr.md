# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: DeepSeek (for Mark Wylde)
- Change: resync-event-replay-after-restart

## In-Force ADR Context Reviewed

Depth of review: every ADR from 0001 to 0186 was screened by its title; ADR-0008, ADR-0011, ADR-0168, and ADR-0179 were read because a change to the ordered event journal's replay and resync sits on the client/host/protocol boundary those records define.

- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - read; the change alters only how the server's own protocol implementation answers a replay request. Hosts stay protocol-blind and the server still owns workspace and terminal state. No conflict.
- openspec/adr/0011-security-trust-boundary-model.md - read; the resync path already exists and is reached only for an authenticated subscription. Replay projection and authorization are unchanged, no new authority is asserted, and the change crosses no boundary in the model. No conflict.
- openspec/adr/0168-remote-connections-carry-only-on-screen-terminals-in-compressed-frames.md - read; it governs what remote connections carry and how frames are compressed, not the revision the ordered event journal replays from. No conflict.
- openspec/adr/0179-a-json-query-result-too-large-for-the-header-travels-in-the-body.md - read; it governs oversized query results, not event replay or the resync envelope. No conflict.
- Screened by title and not engaged: every other ADR from 0001 to 0186. The change makes the existing resync path reachable when a client's revision is ahead of the journal; it introduces no durable pattern, technology, boundary, or contract beyond one requirement in `server-runtime-and-protocol`.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The highest ADR sequence number in use is 0186.
