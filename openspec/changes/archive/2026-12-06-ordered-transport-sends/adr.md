# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: DeepSeek (for Mark Wylde)
- Change: ordered-transport-sends

## In-Force ADR Context Reviewed

Depth of review: every ADR from 0001 to 0183 was screened by its title; ADR-0008, ADR-0011, and ADR-0168 were read because a byte-transport change sits on the client/host/protocol boundary those records define.

- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - read; the change alters only how the client's own protocol implementation orders frames it has already accepted. Hosts stay protocol-blind and the server still owns state. No conflict.
- openspec/adr/0011-security-trust-boundary-model.md - read; the authenticated client-to-server transport boundary is unchanged. Every frame is still validated against the same bounds before it is written, no new authority is asserted, and the change crosses no boundary in the model. No conflict.
- openspec/adr/0168-remote-connections-carry-only-on-screen-terminals-in-compressed-frames.md - read; it places compression, queueing, and ordering decisions on the original frame before the transport and leaves that layering intact. This change orders concurrent sends within the transport, after those decisions, and changes no compression or wire format. No conflict.
- Screened by title and not engaged: every other ADR from 0001 to 0183. The change orders concurrent sends inside one client transport; it introduces no durable pattern, technology, boundary, or contract beyond adding one requirement to `server-runtime-and-protocol`.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The highest ADR sequence number in use is 0183.
