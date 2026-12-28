## Context

Evidence from the server journal for 2026-12-27 and the relay source
(`terminay.com/server/signaling.js`):

- `reregistered` is logged before the attempt, so `reregistered` then `failed`
  means one attempt that failed.
- In incident 1 attempts failed about 70 ms after starting, both scopes at once,
  including a freshly rotated pairing room, and the restarted process also
  failed to connect at 16:48:42. That points at the network or the relay, not at
  server state. The journal records no error text, so which of the two is
  unknown.
- After 16:46:52 two interleaved retry loops are visible for pairing.
- In incident 2 the server ended the connection (`code: timeout`) while the peer
  stayed `connected` with ICE `disconnected` then `new`, so no liveness signal
  retired it.

## Goals / Non-Goals

**Goals:** a server takes clients again without a restart.

**Non-goals:** changes to the relay, clients, ICE grace rules, or Desktop's
report of a failed exposure.

## Decisions

- **The security boundary is unchanged.** Every re-registration sends the same
  signed `host-ready` / `device-host-ready` and the relay stays data-blind and
  untrusted: all it can do by going silent or refusing is delay registration.
  Failure diagnostics carry only a class, never relay text (ADR-0011).
- **One serialized refresh chain per scope** and one pending retry timer. A
  queued recovery refresh is dropped if a registration has succeeded since it
  was asked for. Alternative: cancel in-flight attempts; more states to get
  wrong.
- **A 10 s bound on each attempt**, matching the startup bound.
- **Silence deadline, not a ping.** The hosted relay already pings every 30 s.
  Each ping re-arms a one-shot 75 s deadline, which is an ADR-0028 decision 3
  deadline on an event source and sends nothing. A socket that has never been
  pinged (the loopback direct relay) is not judged. Once any socket has been
  pinged, each later one is armed when it opens. A late timer (the process
  slept) re-arms once, per ADR-0041. Alternative: the server's own ping, which
  ADR-0028 forbids without the owner's approval.
- **Retry delay grows from 2 s to 30 s** and resets on success. The retry
  itself already exists. It has no attempt limit, because giving up is the
  defect being fixed; ADR-0028 names bounded retries only, so the owner is asked
  to confirm this in the pull request. No approval is recorded here.
- **Retire a peer 1 s after its application connection ends.** The lane `close`
  event normally retires it first; the delay lets a refusal already sent reach
  the client. The ICE grace period (up to 60 s) is unrelated and too long.
- **Startup tolerance is for the standalone server's startup exposure only**, a
  deliberate narrowing of ADR-0120's one code path: a person running a runtime
  command wants the error. A refusal (an `error` reply or close 1008) still
  fails closed.

## Risks / Trade-offs

- A server that reports ready may not yet be registered → each failed attempt
  is recorded with its class.
- With `hosted,direct`, a hanging hosted pairing attempt holds the shared
  pairing queue for up to 10 s. Before, it held it for ever.
- The hosted relay answers `error` for its own faults too (database, rate
  limit), so one of those during startup still ends `--expose` startup, as
  before. Telling them apart needs the relay to mark them.
