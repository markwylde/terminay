## Context

`apps/terminay-server/test/websocket-ping-flood.test.mjs` drives the real direct
signaling relay over a real HTTP upgrade. One test pauses its client's socket,
then floods pings in batches of 30 and requires the relay to drop the peer only
after the kernel buffers fill (`sent > 1000`); the other keeps a reading client
connected through 5,000 pings.

The drop is `ws`'s `maxPendingAutoPongs` bound of 60 (the server's
`WEBSOCKET_PONG_LIMIT`, spread into the relay's `WebSocketServer` for ADR-0011's
untrusted-network edge). The count is the automatic pongs the socket holds whose
write has not completed — not the number the peer has left unread. It falls when
each write completes.

The test currently paces batches on the bytes the server has **read** (commit
`db1e9d383`). Reading does not complete a write, so on a loaded runner several
batches' pongs can be outstanding at once, the count passes 60, and the relay
drops the peer after ~120 pings — a burst the pacing was supposed to prevent
(issue #1101). The server is correct.

The boundary crossed is the same untrusted-network resource edge as ADR-0011:
this change only makes the test that exercises it deterministic and crosses no
new boundary.

## Goals / Non-Goals

**Goals:**
- The flood test's verdict no longer depends on machine speed.
- It still proves the backlog case: the peer is dropped only once the kernel
  buffers fill, not for one burst of 60+ pings.
- A reviewer can reproduce the flake deterministically.

**Non-Goals:**
- Changing the relay, the pong bound, or any product behaviour.
- Changing CI jobs, their timeouts, or the test invocation.

## Decisions

- **Pace on completed writes, not reads.** The test wraps the server-side raw
  socket's `write` and counts, per connection, the completions that carry a
  callback — one per pong. (A pong is two `write` calls on a corked socket, and
  only the second carries the callback; the 101 handshake is a separate write.
  Counting completion callbacks, not raw writes, keeps an idle connection and
  the handshake from moving the count.) A batch is sent only once the server has
  completed writing the previous batch's pongs, so the pending count stays at
  the batch size (30) — under the cap — for as long as the kernel accepts
  writes. This is the quantity the cap bounds, so no scheduling slowdown can
  turn a paced flood into a burst.
- **Stop pacing on the server's own queued-bytes signal, never a wall-clock
  bound.** Once the kernel buffers fill, writes cannot complete. The wait ends
  when the server socket reports queued bytes it cannot hand to the OS
  (`writableLength > 0` or `writableNeedDrain`), a public Node signal. There is
  no timeout deciding the kernel is full, so a slow machine cannot make the test
  stop pacing early and trip the cap on a burst. The alternative — a bounded
  wait — was rejected because it brings machine speed back into the verdict.
- **Simulate the loaded runner deterministically.** Each write completion is
  deferred by a fixed chain of `setImmediate` turns, so write completions lag
  reads by construction and the read pacing fails every run instead of
  intermittently. The delay is a fixed count of loop turns, not a wall-clock
  value. The pull request's reproduction records the runner's socket buffer
  sizes, so a reviewer can tell a pacing trip from a genuinely small kernel
  buffer.
- **Leave the wait on a drop, and bound it.** If the server drops the peer
  before the kernel buffers fill, its socket is destroyed and no further writes
  complete, so the wait must also end on that. A paused client only notices the
  drop once the loop keeps pinging, so the drop condition ends the wait, not the
  loop. A generous deadline inside the wait stops a genuinely stuck server and
  fails with the number of pongs written, instead of hanging to the test
  timeout. The deadline bounds a fault; it never decides that the kernel is
  full.

## Risks / Trade-offs

- **A kernel buffer so small that the peer is dropped at ~120 pings for the
  backlog itself.** → The pull request's reproduction records the socket buffer
  sizes (`tcp_wmem`, the drop point in pings) so this is visible; on the
  loopback default the buffer holds tens of thousands of pongs, far above the
  1000 the test requires.
- **The `writableLength` signal is transient during a write.** → The wait runs
  after the batch is sent, outside any cork window, so it observes queued bytes
  only when the kernel has refused them.
- **The simulation changes the socket the test drives.** → It only defers a
  completion callback; the bytes written and the relay's behaviour are
  unchanged, and the second, reading-peer test runs without the simulation.

## Migration Plan

Test-only; revert the test change to roll back. Nothing persists.

## Open Questions

- None.
