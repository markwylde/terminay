# ADR-0168: Remote connections carry only on-screen terminals, in compressed frames

Status: accepted
Date: 2026-12-04

## Context

A phone reconnecting on the same Wi-Fi as its server finished its WebRTC
handshake in about 300 ms. It then received about 13 MB in ten seconds over a
data channel that manages 1–1.5 MB/s, and left its terminal blank meanwhile.
Every terminal panel in the window was attached whether it was visible or
not. Each one hydrated from a full checkpoint and streamed every redraw it
printed. Nothing on the wire was compressed.

## Decision

1. Frames the server sends may be compressed with raw DEFLATE, one frame at a
   time, wrapped as `TRMZ` + original length + data. The client asks for
   this in its hello, and the server grants it per route. Compression is the
   last step before the transport: queueing, ordering, congestion and
   positions are decided on the original frame and measured in its bytes.
2. On a connection that is not the desktop's own local server, a terminal
   panel that is not on screen holds no attachment. It keeps its emulator and
   the position it last rendered, and resumes from that position when it is
   shown. It also attaches when its session exits or when local input is
   dispatched to it.

## Consequences

- Reconnect and steady-state traffic scale with what is on screen, not with
  how many terminals the window holds.
- Terminal sync semantics are unchanged. Both decisions change only when an
  attachment exists and how its frames are carried.
- The desktop's local connection keeps today's behaviour, including live
  switcher previews and exit handling for hidden terminals.
- On remote connections, a hidden terminal's switcher preview is its last
  rendered line, and OSC 52 writes from a hidden terminal are not seen.
- Frame decoding has a second entry point. It is bounded by the declared
  length and the negotiated frame limit.
