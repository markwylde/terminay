## Context

Server logs from a phone on the same Wi-Fi as the server (2026-12-04, 07:35
and 07:40 reconnects) show:

- `client-join` to every lane open: about 300 ms, over a direct `host`/`prflx`
  UDP pair.
- The application lane's outbound bytes in the first 10 seconds of each new
  generation: 12.98 MB and 13.34 MB, followed by a steady 20–40 KB/s.
- An earlier generation that was left alive for 46 minutes: 725 MB outbound.

The workspace holds 9 terminal sessions. The workspace projection itself is
small (the persisted workspace file is 22 KB and settings 2.6 KB). The bulk is
terminal presentation: each mounted panel attaches on mount, and a fresh
attach sends a serialized checkpoint (up to 2 MiB) plus a raw tail (up to
1 MiB). Every attached panel then receives live output whether or not it is
visible: `ProjectWorkspace` keeps every project and folder mounted behind
`visibility: hidden`, and dockview keeps inactive tabs React-mounted.

## Goals / Non-Goals

- Goal: a reconnect sends roughly what the visible terminal needs, not what
  every terminal in the window has printed.
- Goal: bytes on the wire for terminal output drop by the ratio ANSI streams
  compress at, with no change to what any emulator parses.
- Goal: the server log says what the bytes were.
- Non-goal: changing terminal sync semantics. Positions, acknowledgements,
  checkpoints, skips, congestion suppression and the replay window behave
  exactly as before. Both changes only alter when an attachment exists and
  how its frames are carried.
- Non-goal: the desktop's own local connection. It has no network cost, and
  its hidden terminals keep feeding local macros, the switcher preview and
  exit handling exactly as today.
- Non-goal: compressing what the client sends. It is keystrokes and small
  commands.
- Non-goal: shortening the resume probe or the first recovery backoff.

## Decisions

### Compression is the last step before the transport

`OutboundDeliveryPump` decides order, coalescing, dedupe, skips and
congestion on encoded protocol frames. Compression is applied in its drain
loop, after a frame has been chosen and immediately before
`transport.send`. Queue limits, unconfirmed-byte budgets and congestion
detection therefore keep measuring the original frame sizes. Their
thresholds mean what they meant before, and a slow link cannot trip them any
earlier than it does today.

Each frame is compressed on its own with raw DEFLATE. A shared streaming
dictionary is out: the pump drops and replaces frames (skips,
`event_resync`), so any frame must be decodable without the ones before it.

Wire format of a compressed frame: the ASCII magic `TRMZ`, a big-endian `u32`
holding the original frame length, then the raw DEFLATE data. Only frames of
at least 1 KiB are compressed, and only when the result is smaller. The
channel fragmenter passes any message without the `TRMF` magic through
unchanged, and the phone's session shell checks only frame size, so `TRMZ`
crosses it without a shell change.

Negotiation is two-sided. The client advertises `connection.deflate-frames`
in its hello only when `DecompressionStream('deflate-raw')` exists. The
server enables the encoder for that connection only if its route allows it:
the hosted (WebRTC) route and the network WebSocket route do, and the
desktop's in-process route does not. The encoder is installed after
`server_hello` has been sent, so the hello is never compressed.

The client inflates in its read loop, which is already serial, so frame
order is kept. An inflated frame larger than its declared length, larger
than the negotiated `maxFrameBytes`, or of a different length fails the
connection as a protocol error, the same as any malformed frame.

Boundary: protocol framing inside the authenticated, encrypted application
lane. Nothing crosses the hosted relay that did not before; the relay still
carries signaling only.

### Hidden terminals park on remote connections

A terminal panel is on screen when its workspace is in front
(`TerminalWorkspaceVisibleContext`) and dockview reports the panel visible.
On a connection whose host profile is not local, a panel that is not on
screen is parked:

- A parked panel has no attachment. Parking calls `detach()` and retires
  the binding the way a rebind does. It does not dispose the emulator,
  clear its buffer, or forget `renderedPositionRef`.
- A panel that mounts off screen does not attach. Its first attach happens
  when it first comes on screen, as a fresh presentation, the same as today's
  mount.
- Coming on screen resumes from `renderedPositionRef` through the existing
  rebind and resume path. That is the path reconnect recovery uses today.
  A refused position becomes a fresh presentation, with the last display
  kept on screen, as specified in Post-reconnect restoration.
- A parked panel wakes and attaches while still off screen when the
  workspace projection reports its session `exited`, so the exit event,
  trailing output and auto-close follow today's path. It also wakes when
  local input is dispatched to it (macros), and the input queue holds that
  input until the attachment controls the session, as it does during any
  replacement attach. A panel woken this way stays attached until it is next
  shown and hidden again.
- Parking releases the presentation lease. Off-screen terminals already do
  not resize their PTY, so a phone holding the lease for a terminal it is not
  showing only blocked other devices.

Boundary: none crossed. Attach, resume and detach are existing
authenticated, connection-scoped operations; the server's view of who may
attach is unchanged.

### Traffic summary

The pump keeps a counter per message kind: frames, original bytes, wire
bytes. The kind is taken from the envelope the connection already holds when
it queues the frame: `terminal` for terminal output and skips,
`event:<event>` for subscription events, `result:<operation>` for query and
command results (a query result is mapped back to its query's operation by
correlation id), and `<type>` for everything else. Every 10 seconds, if
anything was sent, and once on close, the connection reports a
`phase: 'traffic'` delivery diagnostic with the counters since the previous
report. The server writes it as `component: server-connection`,
`event: traffic`. Kinds are protocol operation and event names, never
payloads, identities or paths.

## Risks / Trade-offs

- A hidden terminal's switcher preview line shows what it last rendered
  rather than its latest line, and one that has never been shown has no
  preview. The spec already allows both: the preview is a read of what this
  window renders.
- OSC 52 clipboard writes from a parked terminal are not seen. Clipboard
  writes are already live-only.
- Switching to a parked terminal costs one resume round trip. With
  compression that is typically tens of KB.
- The server spends CPU deflating. At the default level, deflate runs at
  tens of MB/s on one core, well above what any remote link carries.
