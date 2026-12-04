## Why

Coming back to Terminay on a phone takes several seconds to reconnect. The
terminal then stays blank for up to ten seconds more, even with the phone and
server on the same Wi-Fi. The reconnect is not what is slow: the server log
shows the WebRTC handshake finishing in about 300 ms. The time goes on what
is sent afterwards. Each reconnect pushes about 13 MB down the application
lane in its first ten seconds, at the 1–1.5 MB/s a WebRTC data channel
manages on a phone. A connection left open sends about 260 KB/s for as long
as it lives: one 46-minute connection sent 725 MB.

Two things cause it:

- Every terminal panel stays attached while it is hidden: other tabs, other
  projects, other folders. Each one hydrates from a full checkpoint when the
  page loads, and streams every redraw it prints for as long as it is
  attached, even though nobody can see it. Agent TUIs redraw constantly.
- Nothing on the wire is compressed. Terminal redraw streams are cursor
  moves, SGR sequences and repeated text, which compress about tenfold.

There is also no way to tell what the bytes are. The server logs one byte
count per lane, so "13 MB" cannot be broken down into terminals, workspace
projections, or anything else.

## What Changes

- **Compressed frames.** A client that can inflate says so in its hello
  (`connection.deflate-frames`). The server then deflates each large frame it
  sends as the last step before the transport, after every queueing,
  congestion and ordering decision has been made on the original frame. The
  client inflates it back to the identical bytes before decoding. Clients
  that do not ask, and every frame the client sends, are unchanged.
- **Hidden terminals let go of their stream on remote connections.** On any
  connection other than the desktop's own local server, a terminal panel that
  is not on screen detaches from its terminal and keeps its emulator and the
  position it last rendered. When it comes back on screen it resumes from
  that position, which is the same resume reconnect recovery already uses:
  only the output it missed is sent, or a fresh checkpoint when that has
  fallen out of the replay window. A panel that has never been on screen does
  not attach until it is. A hidden terminal whose session exits, or that a
  macro writes to, attaches again so its exit and its input follow the paths
  they follow today.
- **Traffic broken down by kind.** Every server connection writes a
  `traffic` record to the server log every 10 seconds while it is sending,
  and once when it closes. The record gives frames, original bytes and wire
  bytes per message kind (terminal output, each event, each query or command
  result). It holds metadata only.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: frames may be compressed on the client's
  request; per-connection traffic summaries.
- `terminal-stream-congestion-and-recovery`: remote terminals off screen do
  not hold an attachment; post-reconnect restoration covers the terminals
  that are attached.

## Impact

- `packages/protocol`: compressed frame codec and the capability name.
- `packages/server-core/src/outboundDelivery.ts`, `connection.ts`: the wire
  encoder, per-kind traffic counters, the `traffic` diagnostic.
- `packages/client-core/src/client.ts`: advertising the capability and
  inflating frames in the read loop.
- `apps/terminay-server/src/remote/hostedDiagnosticLog.ts`: writing the
  `traffic` record.
- `src/components/TerminalPanel.tsx`, `src/App.tsx`: parking hidden terminals
  on remote connections.
- The desktop's own local connection keeps every terminal attached, as today.
