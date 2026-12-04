# ADR-0167: The direct signaling endpoint's host is the server itself, reached over loopback

Status: accepted
Date: 2026-12-04

## Context

ADR-0015 lets a standalone server serve its own data-blind signaling endpoint
at `/signal`, routing between "one registered host" and admitted clients. It did not
say who may register as that host. The endpoint listens on every interface and
does not verify host-key proofs, so any peer that sent `host-ready` while the
slot was empty became the host (issue #756). The server's host reopens its
socket on every pairing refresh, so the slot is empty regularly, and a LAN peer
could deny direct pairing and reconnects for as long as it held it. That is
unbounded denial of service, which ADR-0011's signaling row rules out.

## Decision

On the direct signaling endpoint, host registration (`host-ready`,
`device-host-ready`) is accepted only from a peer whose kernel-reported TCP
address is loopback. The server's own host always connects to its relay over
loopback. Any other peer that sends a host frame is disconnected without
touching the host slot. Forwarding headers never count as a peer address.
Client frames stay open to every address.

This adds to ADR-0015; it does not replace it.

## Consequences

- Off-machine peers can no longer take the direct host slot. Denial of service
  from the LAN is limited to what the handshake caps already bound.
- Anything on the server's machine that forwards remote traffic to `/signal`
  (a reverse proxy, `ssh -L`, `kubectl port-forward`, a userspace port
  forwarder) makes remote peers look like loopback. Registration through it
  falls back to first-come, and operators are told so in the runbook.
- The direct listener must accept loopback connections: its bind address is a
  wildcard or `127.0.0.1`.
- Same-machine processes can still reach loopback. Closing that gap would need
  a server-held registration secret, recorded as a future decision if needed.
