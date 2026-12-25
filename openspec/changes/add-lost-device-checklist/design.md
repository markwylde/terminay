## Context

A server alone decides who it trusts (ADR-0013, ADR-0230). `remote-access.status` lists its trusted devices and `remote-access.revoke-device` withdraws one: it ends every invite chain durably, closes the device's connections and refuses its reconnect. Any paired device already holds the admin scope these need. A window shows one server, and Desktop main carries application traffic as opaque bytes.

## Goals / Non-Goals

**Goals:** one place that says what each action does, and that revokes a chosen device on each known server with an honest result per server.

**Non-Goals:** new revocation operations, new authority, consent and invite enforcement (#1632), queued offline revocation, ending Puzed sessions from Terminay.

## Decisions

### The window's bundle talks to each server over the existing connection lane

For a saved server other than the window's own, the checklist asks the host for that profile's byte endpoint (`connections.attach`), runs one protocol client over it, performs one read or one revocation, and detaches. The window's own server uses its live client.

**Boundary crossed:** ADR-0047's one server per window, for one operation at a time (ADR-0238). Only Desktop's packaged bundle is given the lane; a server-supplied bundle in a browser is not. The host keeps every credential and picks the transport, the server authorises with this device's own trust, and Desktop main still decodes nothing. At most four servers are read at once, a revocation never waits behind those reads, and each operation is given up after 60 seconds. A window the server refuses at its window limit is shown as unavailable.

*Alternative:* have Desktop main run the protocol client and add `incident.*` host actions. It would make main decode feature commands, which `connections-and-client-hosts` forbids, and leave the browser host without the feature.
*Alternative:* a new `/api/devices` endpoint on the signaling lane. That is a second revocation path to secure, and older servers would not have it.

A lane lives only for one operation, so nothing is held open and no server window slot stays taken. A host that cannot attach, or a failed attach, is a per-server outcome, not an error of the checklist.

### A server never opened here is never opened by the checklist

A profile that is only in the account (`synced`) has no identity on this device. Attaching it would enrol this device, which is the opposite of incident response. It is shown as unavailable, with how to manage it from a trusted device.

### Outcomes are derived, never assumed

`revoked` is shown only when the revoke command answered and the returned status no longer lists the device. A lane that closes before the answer is "not confirmed". A server that answers `forbidden`, or refuses this device's credential, is permission denied. Titles lead with the product's status words (Offline, Stopped, Failed); the reason, including permission denied, is in the detail. Retry sends the revocation again even when the device is no longer listed, because a revocation that took effect in memory but failed to save is reported as failed and only another attempt proves it saved.

### Nothing is stored or logged

Inventory and outcomes live in component state. No device or server id is written to disk, logs or diagnostics. After a restart the checklist reads each server again, so what it shows is what the server says.

### The reading device is marked by the server

Only the server knows which record is the connection asking. The status projection adds `thisDevice: true` to that record. A server that does not send it gets a confirmation that warns the reader may be revoking the computer in their hand.

### Puzed sessions are a link

`https://auth.puzed.com/security` is the account page whose "Where you're signed in" section ends sessions. The address is a constant, not taken from a server or account record.

## Risks / Trade-offs

- [A revocation the server could not save leaves its list at once] → the failure says to retry before closing, because the device may be trusted again after a restart.
- [An attach is briefly visible as a connected saved server] → accepted; it ends with the operation.
- [An attach supersedes a live lane to the same profile] → a profile this window already holds a connection to uses that connection's client instead.
- [A server is slow or gone] → every operation is bounded and reports "offline"; servers are read independently.
- [`one-window-one-server` removes attach] → ADR-0238 keeps `attach` and `detach`; that change's tasks are updated.

## Migration Plan

Additive. A client against an older server simply does not get `thisDevice`.

## Open Questions

- None.
