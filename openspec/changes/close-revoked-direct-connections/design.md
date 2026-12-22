## Context

`LocalUiServer` authenticates `/protocol/stream` with a one-use device ticket (or the loopback pairing token) and hands the socket to `ServerCore`, keeping nothing by device. `StandaloneRemoteAccess` owns the connections list and `remote-access.close-connection`, but only for peers its pairing hosts report. `ServerRemoteExposure.onDeviceRevoked` has one subscriber, the pairing host. The boundary crossed is device trust: revocation is the administrator's only way to withdraw a device's admin authority.

## Goals / Non-Goals

**Goals:** close, list and individually close device connections on the server's own listener.

**Non-Goals:** the pairing-token connection (no device to revoke; an open one is the administrator's own and is unaffected); what stopping exposure does to the HTTP listener; automation triggers.

## Decisions

- **`StandaloneRemoteAccess` holds the registry.** It already owns the list, `closeConnection` and revocation commands, and it subscribes to `onDeviceRevoked` itself, so no caller can forget to. Alternative: track inside `LocalUiServer`, which leaves a second list to merge and a second subscriber.
- **`LocalUiServer` takes one `deviceConnections` option**: name the device behind a credential, and admit a connection with a `close` handle. The listener stays ignorant of remote access, and `cli.ts` wires the two. Alternative: give the listener the controller itself, which couples it to exposure.
- **The handle closes the `ServerConnection`, not the socket**, so reading and in-flight work stop at once rather than after the close handshake. Release follows the server connection or its socket closing, whichever is first; revocation and list closure remove entries themselves, synchronously and before calling the handles, so the status they answer with is already correct.
- **Admission is refused for a device that is not trusted** (and after shutdown). A refused connection is closed and never started. Credential acceptance is asynchronous, so revocation can fall between it and admission.
- **These connections are kept apart from pairing-host peers.** Stopping exposure clears host peers because it closes them; it does not close listener sockets, so their entries stay until the sockets end. `closeConnection` on either kind closes the device's connections of both kinds.
- **Revocation closes immediately.** A device revoking itself loses the reply rather than keeping authority. A server identity reset keeps its existing order: it answers, waits its short grace, then revokes, which closes these connections.

## Risks / Trade-offs

- [A client ignores the close frame] → the server connection is closed and reads nothing more; `ws` destroys a socket whose close handshake goes unanswered.

## Migration Plan

None; ships with the server.

## Open Questions

None.
