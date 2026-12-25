## Context

`RemoteConnectionManager` holds a time-boxed exposure window and reports
`disabled` both after `stopExposure()` and after the window expires. A standalone
server calls `start()` at startup even when unexposed, so its first window lasts
five minutes. `rotateHostedPairing()` throws on `disabled` before
`ensureExposureCovers()` can renew. A sleeping host misses the pairing host's
periodic refresh and reaches the same state.

## Goals / Non-Goals

**Goals:** mint a room after a lapse; keep a stopped exposure stopped.

**Non-Goals:** changing window lengths, adding a renewal timer, or changing
`RemoteExposureController` in `server-core`.

## Decisions

- `ServerRemoteExposure` records that an exposure stands: set once `start()` has
  created its room (either URL format), cleared by `stopExposure()` and
  `shutdown()`. `rotateHostedPairing()` throws only when none stands, then renews
  through `ensureExposureCovers()`.
- A standalone server's stop command does not call `stopExposure()`;
  `StandaloneRemoteAccess` enforces it by closing its pairing hosts and refusing
  to mint while unexposed. That is unchanged.
- Alternative: make the manager distinguish `expired` from `disabled`. Rejected:
  it widens `ExposureState` across `server-core` for one caller.
- Alternative: renew on a timer while unexposed. Rejected: a sleeping host misses
  timers, and it would hold admission open on a server nobody exposed.

This crosses the remote-exposure authority boundary owned by the server. The
window is renewed only when a room is minted: on an administrator command, or by
a running pairing host's refresh. Both exist only while exposure is on.

## Risks / Trade-offs

- A mint that fails after renewing leaves the window open → the exposure still
  stands, and no room exists to pair through.
- Desktop's pairing host refresh renews a lapsed window after a sleep →
  intended: exposure stands until stopped. Desktop's own commands still refuse
  until then; outside #1460, reported in the pull request.
