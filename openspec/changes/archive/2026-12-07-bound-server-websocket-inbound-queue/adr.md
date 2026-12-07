# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: DeepSeek (for Mark Wylde)
- Change: bound-server-websocket-inbound-queue

## In-Force ADR Context Reviewed

Depth of review: every repository-level ADR was screened by its title; ADR-0008,
ADR-0011, and ADR-0168 were read because a byte-transport memory bound sits on
the client/host/protocol boundary those records define.

- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - read; the change bounds memory inside the server's own transport implementation. Hosts stay protocol-blind, the server still owns state, and clients remain untrusted. No conflict.
- openspec/adr/0011-security-trust-boundary-model.md - read; the authenticated client-to-server transport boundary is unchanged. Every frame is still validated against the same bounds before it is accepted, no new authority is asserted, and failing closed on a flooding client is exactly the model's untrusted-peer posture. No conflict.
- openspec/adr/0168-remote-connections-carry-only-on-screen-terminals-in-compressed-frames.md - read; it places compression, queueing, and ordering decisions on the original frame before the transport. This change bounds the queue that already exists in the server WebSocket transport, after those decisions, and changes no compression or wire format. No conflict.
- Screened by title and not engaged: every other repository-level ADR. The change adds one resource bound inside one transport and introduces no durable pattern, technology, boundary, or contract beyond adding one requirement to `server-runtime-and-protocol`.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The highest ADR sequence number in use is 0186. No repository-level ADR records
the WebRTC data-channel inbound queue limit this change mirrors; that bound is a
protocol default and a `server-runtime-and-protocol` requirement, not an
ADR-level decision, so this change records no ADR either.
