## Context

`RemoteDeviceAuthentication` holds pending challenges in one `Map` keyed by
challenge id. `createChallenge` refuses a new challenge when the map's total
size reaches `maxChallenges` (64), and `verify` deletes the challenge only after
the signature checks out. Two consequences follow:

- The bound is a shared pool. A device that fills it denies every other device a
  challenge, so a few leaked device ids are enough to lock out all reconnect
  attempts until the 60-second TTL drains the pool.
- A failed verify leaves its challenge in the pool for the whole TTL, so a wrong
  signature spends a shared slot rather than the attempt.

Challenges are minted by the server after transport authentication and are
already bound to one device, one server, and one session origin. The pool is the
only place where one device's activity can affect another's.

In the running server, `ServerRemoteExposure.createDeviceChallenge` applies a
per-device rate limiter before it reaches this class: five attempts per 60
seconds, keyed by device id. With a 60-second challenge TTL, a device therefore
holds at most about five pending challenges in production, and filling the old
shared pool of 64 took about thirteen leaked device ids. The rate limiter is the
primary bound; the per-device cap in this class is the backstop for callers that
do not rate-limit.

The relevant in-force decisions are ADR-0011 (the trust-boundary model, whose
`Server ↔ remote device/WebRTC` row requires bounded channels and closed revoked
peers) and ADR-0013 (device-bound approval and credentials only on
transport-authenticated channels). Bounding one device's pending challenges is
the same class of admission control, inside the same boundary; it changes no
credential path, key, or transcript.

## Goals / Non-Goals

**Goals:**
- A device that reaches its pending-challenge bound is refused, and no other
  device is affected.
- A verify attempt spends its challenge whether it succeeds or fails.
- Keep the challenge and ticket shapes, the reconnect sequence, and every
  existing acceptance and refusal unchanged.

**Non-Goals:**
- Changing the challenge TTL, the ticket TTL, or the per-device creation rate
  limit in `ServerRemoteExposure`.
- Changing how a challenge is bound to a device, server, or session origin.
- Adding a global cap that a device could still monopolise.

## Decisions

**Bound pending challenges per device, not in one pool.** `createChallenge`
counts the pending challenges whose `deviceId` matches the requesting device and
refuses when that count reaches `maxChallengesPerDevice`. The pool is bounded by
(registered devices × the per-device cap) instead of one shared number, so one
device cannot deny another. Registration requires host approval (ADR-0013), and
`createDeviceChallenge` already rate-limits creation per device, so the total is
bounded by approved devices and the creation rate, not by an attacker's choice
of one device. Alternative considered: keep a global cap and add a per-device
cap. Rejected — a global cap is exactly the lockout the issue reports; any value
low enough to bound memory is low enough for a few devices to fill.

**Keep the default at 64.** The value is the existing default, now counted per
device. In the server the per-device rate limiter is the binding constraint, so
the cap only matters to a caller that does not rate-limit; lowering it would
change behaviour for such a caller without changing what the server does.
Alternative considered: set the cap to the rate limiter's five. Rejected — the
limiter is a separate, configurable concern, and a cap that mirrors it would
have to move whenever the limiter is configured.

**Spend the challenge on the attempt, before the signature check.** `verify`
deletes the challenge once it has matched the challenge to the requesting
device, server, and origin, then checks the signature. A failed attempt can no
longer leave the challenge pending, so it cannot occupy the device's budget
until expiry. The match check runs first, so a verify naming another device's
challenge does not spend it. What protects the challenge from a party that does
not hold it is the challenge id: 12 random bytes (96 bits) that travel only on
the transport-authenticated channel, so an attacker cannot name a challenge it
was never given. Alternative considered: delete after the signature check but
also on failure. Rejected — it is the same outcome with an extra branch, and it
leaves the challenge live for the duration of the check.

**Rename the option to `maxChallengesPerDevice`.** The old name described a
shared pool that no longer exists; the new name states the unit. The default
stays 64, now counted per device. No caller sets the option today, so the rename
reaches no configuration; a JavaScript caller still passing `maxChallenges`
would be silently ignored rather than rejected, which is acceptable for a
private package with no external callers.

The boundary this crosses is the server's own admission control for one device's
reconnect handshake. It grants no new authority: a device still needs a
registered key, a transport-authenticated peer, and a valid signature, and a
revoked device's challenges are still deleted.

## Risks / Trade-offs

- [A leaked device id still lets an attacker spend that device's budget] → The
  attacker can lock out only the devices whose ids leaked, not every device as
  before. `createDeviceChallenge` takes the device id from the caller, so
  binding creation to the peer's authenticated identity is the next step; it is
  out of scope here, and the per-device rate limiter already bounds the damage.
- [Total pending challenges can now grow with the number of devices] → Each
  device is enrolled only through host approval, creation is rate-limited per
  device, and every challenge expires after 60 seconds; the per-device cap keeps
  any one device bounded.
- [A failed attempt now costs the legitimate device its challenge] → A device
  that fails a signature simply mints another challenge, which is the normal
  reconnect path; the challenge was already single-use on success.

## Migration Plan

None. The change takes effect on the next server start; no persisted state
changes, and no client or protocol change accompanies it.
