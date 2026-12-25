# ADR-0238: A Desktop window may manage another server's devices for incident response

Status: accepted, supersedes ADR-0047 in part
Date: 2026-12-25
Supersedes: ADR-0047 in part

## Context

ADR-0047 binds a window to one server: it opens no connection to a server it is
not showing, and the host never holds two servers' transports for one window.
Someone who has lost a paired computer must revoke it on every server it was
paired with, and needs to see in one place which of them have done so. Opening
each server in turn cannot say that.

## Decision

On Desktop, where every window runs the host's packaged bundle, the user may
open a lost-device checklist that connects to each remembered server for one
operation at a time: reading its trusted devices, or revoking one. The
connection is closed when the operation ends.

- It happens only when the user opens the checklist or acts in it.
- It shows that server's trusted devices and nothing else of it.
- It uses this device's own trust on that server. It never enrols.
- At most four are open for reading at once. A revocation does not wait behind
  reads of other servers.
- A bundle a server supplied is never given this: in a browser, the checklist
  manages only the window's own server.

The host's `connections.attach` and `connections.detach` actions carry it. The
rest of ADR-0047 stands.

## Consequences

- A window holds a second server's transport for the length of one operation.
- Removing attached connections must keep those two host actions.

## Rejected alternatives

- **Desktop main speaks the application protocol and offers revocation
  actions.** Main would decode feature commands, which it does not.
- **A second revocation endpoint on the signaling lane.** Another path to
  secure, and older servers would not have it.
- **Only the window's own server.** The owner could not tell which servers
  still trust the lost device.
