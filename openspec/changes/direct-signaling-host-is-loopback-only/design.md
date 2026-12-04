## Context

`createDirectSignalingRelay` (`apps/terminay-server/src/remote/directSignalingRelay.ts`) serves `/signal` on the standalone server's authenticated HTTPS listener, which binds every interface so LAN clients can reach it. The relay is data-blind (ADR-0015): it routes frames between one registered host and the handshaking client and never verifies a host-key proof. Host registration today is "first `host-ready` wins": a second registration is refused only while the first host's socket is open. The server's own host (`startHostedPairingHost` in direct mode) opens its signaling socket with `connectHost: '127.0.0.1'` and reopens it on each pairing refresh and after any close, so the slot is briefly empty on every refresh. A LAN peer that sends `host-ready` then holds the slot and the real host is refused with `host-already-registered`.

Boundary crossed: **Server ↔ signaling** in the ADR-0011 trust model. Host registration is what stops endpoint substitution, and ADR-0011 requires a compromised relay to cause only *bounded* denial of service. On the direct endpoint nothing authenticated host registration, so one LAN peer could deny pairing and reconnects until the server restarted. That is unbounded denial of service and breaks the ADR-0011 invariant. ADR-0015 says the endpoint has "one registered host" but not who may register.

## Goals / Non-Goals

**Goals:**

- A peer that is not on the server's own machine can never take the pairing or device host slot on the direct endpoint.
- No change to clients, the hosted relay, the frame vocabulary, or the host's own connection.

**Non-Goals:**

- Defending the slot against other local users or processes on the same machine. They can already reach loopback services; a server-held secret would cover them but needs new plumbing through the host frames shared with the hosted relay. Recorded as an open question, not done here.
- Authenticating clients on the relay; the transcript does that, unchanged.

## Decisions

1. **Gate host registration on the peer's TCP address being loopback.** At upgrade, the relay reads `request.socket.remoteAddress` and records whether it is `127.0.0.0/8`, `::1`, or `::ffff:127.x.x.x`. `host-ready` and `device-host-ready` from a socket not so recorded are refused with 1008 `host-registration-needs-loopback` before the slot is consulted. An address that cannot be read counts as not loopback (fail closed).
   - *Alternative: a server-held secret in `host-ready`.* The issue offers this. It also covers same-machine attackers, but the host frames are built by the shared hosted pairing host and the hosted relay would need to ignore the field; the loopback check fixes the reported LAN attack with no protocol change, and the host is in-process and always on loopback. Kept as a possible follow-up.
   - *Alternative: bind a second, loopback-only listener for the host.* More moving parts (a second port, a second TLS listener) for the same guarantee.
2. **Read the address from the socket, never from headers.** `X-Forwarded-For` and similar headers are client-controlled and are ignored. Only the kernel-reported peer address counts.
3. **Precondition: the listener accepts loopback connections.** The host dials `127.0.0.1` on the configured port, so `--http-host` must be a wildcard (`0.0.0.0`, `::`) or `127.0.0.1` in direct mode. That is already required today, because any other bind already breaks host registration. This change states it but does not add startup validation.
4. **The refusal diagnostic carries no address.** `refuse()` already emits `{ type: 'refused', cause }`; the peer address is never added, because diagnostics must not carry addresses.
5. **Clients are not gated.** `client-join`/`device-join` and plane frames keep their current rules; LAN peers are the intended clients.

## Risks / Trade-offs

- [Anything on the server's own machine that forwards remote traffic to `/signal` makes every peer appear loopback: a same-host reverse proxy (the runbook mentions one for browser access), `ssh -L`, `kubectl port-forward`, or a userspace port forwarder] → Protection falls back to today's first-come behaviour, no worse. The runbook will say so and recommend forwarding from another machine or not exposing `/signal` that way. A server-held registration secret would close this gap; it is listed under Open Questions.
- [Container port publishing] → With Docker's default bridge, published ports reach the container from the gateway or the client's own address, so LAN peers stay non-loopback. Other runtimes' port forwarders (for example rootless Podman's) may present the forwarder's address. The same fallback and runbook note apply. In every case the in-process host keeps using the container's own `127.0.0.1`.
- [Same-machine attacker] → Out of scope (Non-Goals); unchanged from today.

## Migration Plan

None. The server's host already connects over loopback; deploying the new server is the whole rollout. Rollback is reverting the relay change.

## Open Questions

- Whether to add a server-held secret to direct host registration, to cover same-machine peers and same-host forwarders. It is not needed to close #756, which is about LAN peers reaching the endpoint directly.
