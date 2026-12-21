# ADR-0227: A window reports connection milestones from a closed set

Status: accepted
Date: 2026-12-21
Supersedes: none

## Context

A window that never connects leaves nothing in the diagnostic history (#1413).
Desktop main can see the port it hands over and the server's side of the
handshake, but only the renderer knows that its transport opened, that the
handshake finished, and that the workspace is ready. Renderers are untrusted
diagnostic sources and have no general logging channel.

## Decision

- The preload exposes one call that names a connection milestone. The values
  are a closed set: `transport-opened`, `handshake-done`, `workspace-ready`
  and `attempt-failed`.
- Desktop main accepts it only from the top-level document bound to that
  window, refuses every other value, and records a fixed event name with the
  window's numeric id. Nothing else the renderer supplies is recorded.
- The records are rate limited as their own source.

Alternatives rejected:

- **Console messages.** Free text, and mixed with everything else a page says.
- **Inferring the window's state from server frames.** The server cannot see
  that a workspace mounted, or that a window stopped before saying hello.
- **A general renderer log.** It would give an untrusted document a writer into
  Desktop's history.

## Consequences

- A stuck window's last milestone names the step it stopped at.
- A new milestone is a change to the closed set, reviewed as one.
- A compromised renderer can record false milestones for its own window, within
  the rate limit, and nothing more.
