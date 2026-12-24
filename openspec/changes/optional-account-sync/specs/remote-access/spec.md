## MODIFIED Requirements

### Requirement: Host approval with a match code

First pairing from a pairing link SHALL require the fragment plus explicit approval on the exposing host. The only other way to enrol a device SHALL be a server invite, as the `account-sync` capability defines. After transport authentication succeeds and the client submits its enrollment request, the server SHALL derive a **match code** with HKDF-SHA256 over the pairing secret using a dedicated label and an info string binding the client nonce, the server host public key, and the SHA-256 of the device public key, rendered as five characters from a 32-symbol alphabet that excludes visually ambiguous glyphs. The server SHALL present a pending approval on the exposing host showing the requested device name and the match code, and the client SHALL compute and show the same code from the same inputs. The device SHALL be enrolled only when the administrator approves that exact pending request on the host; deny, expiry of the pending request after 120 seconds, closure of the peer, or rotation of the pairing room SHALL discard it and consume nothing. A pairing room SHALL hold at most one pending approval, and a second enrollment request on the same room while one is pending SHALL be refused. The match code, approval decision, and device public key SHALL travel only on the transport-authenticated data channels.

#### Scenario: Codes match and the host approves

- **WHEN** the phone shows the same five-character code as the exposing host and the administrator chooses **Approve**
- **THEN** the device is enrolled, the pairing room is consumed, and a connection ticket is returned on the same peer

#### Scenario: Host denies

- **WHEN** the administrator chooses **Deny** or lets the pending request expire
- **THEN** no device is enrolled, the pairing room is unchanged, and the client shows that approval was not given

#### Scenario: Substituted device key changes the code

- **WHEN** a party that observed the QR submits an enrollment with its own device key while the legitimate device is also pairing
- **THEN** the code shown on the host differs from the code on the legitimate device, and the second request is refused while the first is pending

#### Scenario: Match code never crosses an unauthenticated path

- **WHEN** the match code is derived
- **THEN** it appears in no signaling message, URL, log, or HTTP request

### Requirement: Pairing credential security invariants

Pairing URLs SHALL be short-lived and single-use. The fragment SHALL be consumed in memory and SHALL never be sent in an HTTP request, and neither SHALL any value derived from it. Pairing from a link SHALL require the fragment plus explicit approval of the matching code on the exposing host; enrolment by server invite SHALL require proof of a live invite's private key. A public session origin, server id, device id, or match code alone SHALL grant no access.

#### Scenario: PIN entry is masked

- **WHEN** the user pairs a device
- **THEN** no PIN field is presented; the only code shown is the match code, displayed in the clear on both devices so it can be compared

#### Scenario: Public identifiers grant nothing

- **WHEN** an attacker knows the session origin, server id, device id, or match code alone
- **THEN** no access is granted

#### Scenario: Captured QR without approval grants nothing

- **WHEN** a party who captured the QR submits an enrollment
- **THEN** no device is enrolled until the administrator approves that request's match code on the host

#### Scenario: Fragment never travels over HTTP

- **WHEN** the pairing fragment is processed
- **THEN** it is consumed in memory and never included in an HTTP request

#### Scenario: Invite id grants nothing

- **WHEN** an attacker knows an invite id but not its private key
- **THEN** no handshake is started and no device is enrolled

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

### Requirement: Remote access non-goals

Remote access SHALL NOT provide a required account, an account that grants authority over a server, synchronization of device private keys, a connection list readable by a hosted service, a browser-owned Local server, a reusable pairing link, an independent workspace application at `app.terminay.com`, a generic storage, IndexedDB, or cookie proxy between manager and session, or any merging of PWA vault credentials with first-party session-origin IndexedDB or with Safari's copy of the same origin.

#### Scenario: No generic storage proxy

- **WHEN** a framed session requests storage access through the manager
- **THEN** only the closed framed-host schema is available and no generic storage, IndexedDB, or cookie proxy exists

#### Scenario: Vaults are never merged

- **WHEN** the same origin holds both a first-party credential and a PWA vault credential
- **THEN** they remain separate and are never merged

#### Scenario: An account is not authority

- **WHEN** a party presents a valid account sign-in to a server without a device identity or a live invite
- **THEN** the server admits nothing, because no server accepts an account credential

### Requirement: Remote access model and vocabulary

Remote access SHALL be defined by six concepts. A **stable session origin** is the permanent HTTPS origin for one Terminay Server, produced from the configured Session Server template, such as `https://<server-id>.terminay.com`. A **pairing URL** is the advertised one-time enrollment link whose fragment carries the one-time secret and whose non-secret `s` query identifies the stable session origin. A **browser device identity** is one non-extractable private key held by the browser, with the server holding the corresponding public key, device id, name, and revocation state. A **manager profile** is a non-secret bookmark stored by the configured App Server, `app.terminay.com` by default, containing a label, stable session origin, and local timestamps. A **server host key** is a long-lived key pair owned by Terminay Server for its stable session origin, whose private half never leaves the server. A **server invite** is a single-use, expiring key pair minted by a server, which admits one new device in place of a match code.

Each server SHALL have exactly one stable session origin. Credentials created at one origin, or for one server, SHALL NOT authorize another.

#### Scenario: Pairing secret is not a reconnect credential

- **WHEN** a browser device has completed pairing
- **THEN** the pairing secret is spent and future connections prove possession of the browser device key instead

#### Scenario: Host key answers a different question from the device key

- **WHEN** a client reconnects to a stable session origin
- **THEN** the server host key proves the reconnect host is the same server
- **AND** the browser device key proves this is the same paired device

#### Scenario: Credentials do not cross servers

- **WHEN** a credential enrolled for one server or origin is presented to another
- **THEN** it grants no access

### Requirement: Missing framed device identity

If the framed session has no valid device identity, that session page SHALL use a server invite if the manager holds one for its origin, and otherwise SHALL ask for a fresh pairing URL. An identity the server revoked SHALL NOT be replaced by an invite until the user chooses **Forget**. The manager profile SHALL remain until the user chooses **Forget**, which SHALL also delete that origin's vault slot.

#### Scenario: Invalid identity requests re-pairing

- **WHEN** a framed session finds no valid device identity
- **THEN** the session page asks for a fresh pairing URL and the manager profile is retained

#### Scenario: Forget clears the vault slot

- **WHEN** the user forgets a manager profile
- **THEN** the profile and that origin's vault slot are both deleted

### Requirement: Metadata-only diagnostics

Hosted WebRTC liveness SHALL be always-on and local. The Desktop Diagnostics folder SHALL record signaling events plus peer and ICE state, ICE disconnect grace, data-channel open and close, and application-lane counters after a client joins. Standalone `terminay-server` SHALL write the same metadata-only events as JSON lines to stderr and, when configured, `--log-sink`. The framed session bootstrap SHALL log the matching client-side counters to the browser console as `[terminay-session]` JSON lines. Traces SHALL include only peer and ICE connection states; data-channel `readyState` for the fixed labels `control`, `application`, `terminal`, `assets`, `asset`, and `api`; inbound and outbound frame counts, byte counts, last-activity age, and buffered amount on the application lane; inbound kind class (`bytes`, `blob`, `string`, `empty`, `other`) and send failure class; and peer close reasons including `replaced-by-rejoin` and `heartbeat-timeout`.

#### Scenario: Traces exclude sensitive material

- **WHEN** diagnostics are recorded
- **THEN** they contain no PTY bytes, typed input, SDP, ICE candidate addresses, pairing URLs, PINs, tickets, invite ids, invite keys, account keys, account tokens, account subjects, record ids, session ids, or hostnames

#### Scenario: High-frequency frames do not flood logs

- **WHEN** PTY frames arrive at high frequency
- **THEN** one log line is not produced per frame

#### Scenario: Browser-only diagnosis is possible

- **WHEN** a phone or desktop browser runs a framed session
- **THEN** `[terminay-session]` JSON lines in the console can be copied without a Desktop log folder
