## MODIFIED Requirements

### Requirement: Ownership boundaries

Terminay Server SHALL own pairing policy, device registration, public device keys, revocation, pending pairing approvals, application authorization, workspace state, audit history, and the private host key for its session origin. The stable session origin SHALL own browser pairing, WebRTC lifecycle, server-bundle installation for the session it is the primary connection of, reconnect, match-code display, and challenge signing. `app.terminay.com` SHALL own the browser's list of manager profiles, the framed session iframe, the origin-keyed device-credential vault, the short summary connections it opens to list servers, and the transports it opens for servers attached to the framed primary, handing the framed primary one opaque byte endpoint per attached server, and SHALL NOT own approval or the workspace. The manager SHALL itself sign with a vaulted credential only to open a summary connection to the server that credential belongs to. First pairing with any server SHALL happen at that server's own stable session origin. The signaling service SHALL route authenticated WebRTC offers, answers, and ICE candidates for one server session and is untrusted for confidentiality and integrity. TURN MAY relay encrypted WebRTC packets and SHALL NOT terminate the Terminay application protocol.

#### Scenario: Manager does not run the workspace

- **WHEN** a user is on `app.terminay.com`
- **THEN** the manager stores bookmarks, frames session origins, holds framed-session credentials, and opens attached transports and summary connections
- **AND** it does not show match codes or render the workspace

#### Scenario: Signaling admits only authorized parties

- **WHEN** a client attempts to join a pairing room
- **THEN** signaling admits it only with the fragment-derived join credential
- **AND** signaling admits a reconnect host only when that host proves the registered server host key

#### Scenario: Signaling cannot substitute an endpoint

- **WHEN** the signaling service substitutes or proxies a WebRTC endpoint
- **THEN** client verification fails and no application data is exchanged

#### Scenario: Attached transport keeps its credential in the manager

- **WHEN** the framed primary asks the manager to attach another saved server
- **THEN** the manager opens that server's transport with the vaulted credential for that origin and returns an opaque byte endpoint, and the primary origin's code never holds that credential

### Requirement: Bounded handshakes

The host SHALL accept at most one in-progress handshake per pairing room and at most one per device session, and at most four in-progress handshakes across all rooms and sessions. Joins beyond those bounds SHALL be refused without retiring an existing handshake. A handshake that has not completed transport authentication and ticket consumption within 60 seconds SHALL be closed. A ticket spent on a summary SHALL complete the handshake as one spent on an application does.

#### Scenario: Join beyond the bound

- **WHEN** a fifth concurrent join arrives
- **THEN** it is refused and the four in-progress handshakes continue

#### Scenario: Summary completes a handshake

- **WHEN** a peer spends its ticket on a summary
- **THEN** its handshake slot is free for another join, including one by the same device

### Requirement: PWA connection manager surface

`app.terminay.com` SHALL be installable as a PWA and SHALL work as a local connection manager, using the same design tokens, mark, and compact controls as the connected Terminay workspace and following its own **Appearance** choice of Dark, Light and System, with Dark as the default. It SHALL show a list of saved manager profiles beside the details of the selected one, and on a narrow screen one at a time with a way back to the list. The details SHALL offer **Open** as the primary action, which frames the session origin in the current PWA view, with **Open in new tab**, name, colour, icon, notifications, **Live status**, and forget. It SHALL provide **Add server**, which guides the user through a server that already runs or one still to be set up, and then accepts the pairing link by **Scan QR code** (camera or photo) or **Paste pairing URL**. The user SHALL be able to reorder servers by holding a row for one second and moving it, and from the keyboard. The account and notifications SHALL be reached from the header and SHALL NOT be entries in the list. Its application shell and saved profile list SHALL remain available offline, while opening a profile still requires that profile's stable session origin to be reachable.

#### Scenario: Manager works offline

- **WHEN** the installed PWA is opened without network access
- **THEN** the application shell and saved profile list are available

#### Scenario: Opening a profile requires reachability

- **WHEN** the user opens a saved profile whose session origin is unreachable
- **THEN** the connection does not succeed and the origin is not reported as connected

#### Scenario: Reordering does not fight scrolling

- **WHEN** the user touches a row and moves within one second
- **THEN** the list scrolls and no server is picked up

#### Scenario: Reordering

- **WHEN** the user holds a row for one second, moves it above another and lets go
- **THEN** the list keeps that order on this device after a reload

#### Scenario: First visit

- **WHEN** no server is saved or synced
- **THEN** the manager offers the choice between a server that already runs and setting up a new one

#### Scenario: Phone

- **WHEN** the user presses a server on a narrow screen
- **THEN** its details replace the list, and **Servers** returns to the list

#### Scenario: Keyboard reordering

- **WHEN** a row has focus and the user presses Alt+Down
- **THEN** the server moves down one place, keeps focus, and its new place is announced

#### Scenario: Signed out

- **WHEN** the deployment offers an account and nobody is signed in
- **THEN** the top right shows a **Sign in** link and no avatar

#### Scenario: Light operating system

- **WHEN** a user who has never chosen an appearance opens the manager on a light operating system
- **THEN** the manager is dark

### Requirement: Framed-session credential vault

The framed-session vault SHALL be separate from the bookmark list. It SHALL store only that origin's non-extractable device private key plus the non-secret device id and name needed to reconnect. It SHALL live in manager-origin IndexedDB rather than `localStorage`. The session iframe SHALL sign with its own key. The manager SHALL sign with a key only to open a summary connection to the server that key belongs to, and only on a transport whose pinned host key it has verified. Pairing fragments, PINs, tickets, terminal data, and workspace data SHALL never enter the vault.

#### Scenario: Vault contents are limited

- **WHEN** a framed session enrolls a device
- **THEN** the vault holds only the non-extractable private key, device id, and device name for that origin

#### Scenario: Vault is not localStorage

- **WHEN** the manager persists a framed-session credential
- **THEN** it uses manager-origin IndexedDB

#### Scenario: Manager asks for a summary

- **WHEN** the manager lists a server whose live status is on
- **THEN** it signs with that server's vaulted key for that server only, after verifying the server's pinned host key, and stores nothing further

#### Scenario: Host key does not match

- **WHEN** the offer for a summary connection is not signed by the pinned host key
- **THEN** the manager signs no challenge, closes the connection, and says that the server's identity changed and it must be paired again

### Requirement: Closed framed-host message schema

The framed host SHALL use one closed, origin-checked `postMessage` schema for device credentials, server invites, clipboard, microphone, notifications, shell control, layout geometry, and connection control. Layout geometry SHALL be bounded numbers and booleans only. Connection control SHALL be limited to listing saved connection profiles with status, opening a connection and transferring an opaque byte endpoint, closing a connection, and status notifications for open connections. It SHALL NOT proxy WebRTC, workspace frames, or generic storage. The manager SHALL key vault entries only by `event.origin` and SHALL clone a credential only into the iframe that matches that origin, and SHALL never hand a credential for one origin to the code of another. Structured clone SHALL keep the key non-extractable. The manager SHALL deliver a server invite only to the iframe whose `event.origin` is the session origin inside that invite's record, only when that iframe asks for a credential and none is vaulted, and SHALL accept back only a successor's id, private key, and expiry, for an invite it handed to that same iframe and has not yet had answered. It SHALL keep every other field of the record as it was. The account key SHALL never cross the schema. The manager SHALL never sign for a session frame. The session SHALL speak to `parent` only when `parent.origin` is `https://app.terminay.com` and SHALL ignore any other embedder.

#### Scenario: Vault entry is origin-keyed

- **WHEN** a session iframe requests a device credential
- **THEN** the manager resolves the vault slot only from `event.origin` and clones only into the matching iframe
- **AND** an iframe cannot name another origin's slot

#### Scenario: Session ignores foreign embedders

- **WHEN** a session document is embedded by an origin other than `https://app.terminay.com`
- **THEN** it posts nothing to `parent` and ignores that embedder

#### Scenario: Manager never signs

- **WHEN** a session's challenge must be signed
- **THEN** the session iframe signs it and the manager does not

#### Scenario: Open returns bytes, not credentials

- **WHEN** the framed session sends an open-connection message for a saved server
- **THEN** the manager transfers an opaque byte endpoint and sends status updates, and no credential, ticket, or WebRTC state crosses the schema

#### Scenario: Invite reaches only its own origin

- **WHEN** a session iframe asks for a credential, holds none, and a synced record exists for a different origin
- **THEN** the manager answers that no credential exists and delivers no invite

#### Scenario: Session frame tries to rewrite a record

- **WHEN** a session iframe returns a successor that names a server, origin, or host key, or returns one it was not handed an invite for
- **THEN** the manager drops the message and no record changes

### Requirement: PWA add-connection flow

`https://app.terminay.com` SHALL list the manager profiles stored in that browser and SHALL offer **Add server**, which leads to a page to scan the pairing QR with the device camera, choose a photo of that QR, or paste a pairing URL. The PWA SHALL validate the URL, accepting manager-origin hosted links and session-origin `/v1/` links, then use the same **Save and connect** prompt as opening the link in a browser. Confirm SHALL frame the reconstructed session pairing URL without leaving `app.terminay.com`. Opening a saved profile SHALL load that stable session origin in the same fullscreen iframe, where the session authenticates with the vaulted device key and reconnects.

#### Scenario: QR scan uses the same save prompt

- **WHEN** the user scans or pastes a pairing URL inside the PWA
- **THEN** the same **Save and connect** prompt appears and enrollment is framed without leaving `app.terminay.com`

#### Scenario: Saved profile reconnects from the vault

- **WHEN** the user opens a saved manager profile
- **THEN** its stable session origin is framed and the session authenticates with the vaulted device key

### Requirement: Persistence boundaries

The stable session origin, as a first-party document, MAY store the device id and name, the non-extractable browser private key, and non-secret server identity metadata; when the session is framed by the PWA that credential SHALL live in the manager vault instead. The manager origin MAY store manager profiles (label, origin, timestamps), the order, colour, icon and live status choice of each, the appearance choice, and per-origin framed-session device credentials in IndexedDB, and, for a signed-in user, the account subject, a refresh token, and a key check value that cannot decrypt a record. The server MAY store the device id and name, the public device key, the private host key for its session origin, creation, last-seen, and revocation metadata, and security audit events, and for each server invite its id, public key, chain, and expiry but never its private key. The signaling service MAY store the public host key or fingerprint for a session and SHALL never store the private host key.

#### Scenario: Signaling never holds the private host key

- **WHEN** signaling records host identity for a session
- **THEN** it stores only the public host key or fingerprint

#### Scenario: One durable key per credential store

- **WHEN** a browser is enrolled
- **THEN** it stores one durable private device key per session origin as a first-party document, or per manager-vault slot when framed
- **AND** the server stores the corresponding public key and revocation state

#### Scenario: Server state holds no usable invite

- **WHEN** the server's invite state is read from disk
- **THEN** it contains invite public keys only, and nothing in it can enrol a device

### Requirement: Hosted services stay data-blind

The signaling service, TURN service, logs, analytics, and URLs SHALL never contain private device keys, private host keys, pairing fragments, PINs, connection tickets, terminal output, project names, paths, filenames, command history, recordings, settings, or secrets. Host `postMessage` SHALL carry only the closed framed-host schema. The manager vault MAY hold per-origin device credentials for framed sessions and MAY clone a credential only to the matching session origin. A summary SHALL travel only inside the WebRTC connection between a server and the manager page, and SHALL never be sent to or stored by a hosted service. The account record store SHALL hold server invites only as ciphertext it has no key for, under identifiers that reveal no server. Hosted services SHALL remain data-blind for Terminay application content.

#### Scenario: Fragment never leaves the client

- **WHEN** pairing completes
- **THEN** the pairing fragment appears in no manager storage, no session URL after consumption, no request, no log, and no analytics event

#### Scenario: Relay sees no application content

- **WHEN** TURN relays packets for a session
- **THEN** it carries only encrypted WebRTC packets and observes no Terminay application content

#### Scenario: Record store sees ciphertext only

- **WHEN** a synced server's record is stored
- **THEN** the store receives an opaque id, ciphertext of a fixed size class, and a revision, and receives no server name, session origin, host key, or invite key

#### Scenario: Summary stays on the device

- **WHEN** the manager receives a server's summary
- **THEN** no hosted service receives any part of it

### Requirement: Hosted endpoints preserve session isolation

Every session SHALL run at its own origin, because a Terminay Server is untrusted code. The App Server SHALL NOT match the Session Server template, and distinct session ids SHALL produce distinct origins. Both endpoints SHALL use HTTPS, except that loopback hosts MAY use HTTP, and neither SHALL carry credentials, a path, a query, or a fragment. A configuration that breaks these rules SHALL be rejected and SHALL NOT be used to advertise or accept a pairing link.

The signaling relay SHALL accept WebSocket connections on the configured App Server host only when their `Origin` is exactly the App Server origin. On such a connection it SHALL accept only the frames of a joining device: joining a device session, its answer, its ICE candidates, and completion. It SHALL refuse pairing frames and host registration there. A join SHALL be routed, limited and refused as one made at the session origin is, and SHALL grant nothing until the server has checked the device's proof.

#### Scenario: Manager cannot be a session origin

- **WHEN** a session id would produce the App Server origin from the Session Server template
- **THEN** that session id is never minted or accepted

#### Scenario: Placeholder outside the leftmost label

- **WHEN** a Session Server template places `<session>` in any label but the leftmost, or contains it more than once or not at all
- **THEN** the configuration is rejected and no pairing link is advertised

#### Scenario: Insecure non-loopback endpoint

- **WHEN** either endpoint uses `http:` for a host that is not loopback
- **THEN** the configuration is rejected

#### Scenario: Manager joins a saved server

- **WHEN** the manager page connects to `/signal` on its own origin and joins a device session with a valid proof
- **THEN** it receives that server's offer, as a session origin would

#### Scenario: Foreign origin

- **WHEN** a page of any other origin, including a session origin, connects to `/signal` on the App Server host
- **THEN** the connection is refused

#### Scenario: Pairing or hosting at the App Server

- **WHEN** a connection on the App Server host sends a pairing join or registers as a server
- **THEN** the relay refuses that frame
