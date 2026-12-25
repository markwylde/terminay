## Context

Node removes its own `error` listener from a socket before emitting `upgrade`.
From then until `ws` attaches one in `WebSocketServer.handleUpgrade`, the
handler owns the socket. `handleUpgrade` awaits `acceptCredential` in that gap.
The boundary crossed is the listener's unauthenticated network edge.

## Goals / Non-Goals

**Goals:** no socket error on an upgrading connection ends the process.

**Non-Goals:** logging resets, or changing what the listener accepts.

## Decisions

- Attach `socket.on('error', () => socket.destroy())` as the first statement of
  `handleUpgrade`, before any await. It covers every branch: signaling hand-off,
  refusals, the credential wait and the 500 path. The listener stays attached;
  once `ws` owns the socket it only destroys a socket that `ws` would destroy
  anyway. It also absorbs write errors from refusing an already reset socket.
- A listener with no protocol core closes the new stream at once, so no
  transport hears its errors. It attaches its own `error` listener first.
- Rejected: a global `uncaughtException` handler, which would hide unrelated
  faults.

Other raw-socket paths were checked and need no change. The only other upgrade
path, the direct signaling relay, is reached through this handler and refuses or
hands to `ws` synchronously. The accepted sockets of the control endpoint,
approval socket, worktree capture, desktop holder and session holder each get an
`error` listener synchronously on accept. The health server takes no upgrades.

## Risks / Trade-offs

A reset is not logged, as for any other dropped connection.
