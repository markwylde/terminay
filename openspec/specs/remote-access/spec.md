# remote-access Specification

## Purpose

Terminay Server exposes its complete workspace to authorized Desktop and browser devices over WebRTC, using one transport, one device-enrollment model, and one durable browser credential model, so that remote clients see the same server-owned workspace, terminal sessions, application protocol, and responsive UI as the Local Desktop connection.

## Requirements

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

### Requirement: Server-authenticated transport transcript

Every pairing and reconnect generation SHALL use a server-authenticated transport transcript with one canonical, versioned byte serialization. The transcript SHALL include at least a Terminay protocol/domain separator and transcript version; pairing or reconnect scope plus the pairing room or stable session id; stable session origin and server id; server host public key and algorithm; a fresh client-generated nonce for this connection attempt; a server-generated offer/generation id, issued time, and short expiry; a diagnostic cryptographic hash of the offered SDP bytes; and every offered DTLS certificate fingerprint including algorithm and value. The server host key SHALL sign the canonical transcript, and the signature and transcript SHALL travel with the offer rather than as a separate registration claim.

#### Scenario: Fingerprints are verified before use

- **WHEN** a client receives a WebRTC offer with its signed transcript
- **THEN** the client verifies the received offer's DTLS fingerprints against the signed fingerprints before calling `setRemoteDescription`

#### Scenario: Other SDP fields are not an identity boundary

- **WHEN** an untrusted relay normalizes or replaces SDP fields other than the DTLS fingerprints
- **THEN** it can only deny service or relay opaque DTLS packets to the authenticated host
- **AND** it cannot change the authenticated DTLS endpoint

#### Scenario: DTLS alone is insufficient

- **WHEN** WebRTC DTLS encryption is in use without a signed transcript
- **THEN** it is not treated as sufficient host authentication, because signaling carries the SDP fingerprint

### Requirement: First-pairing transport authentication

First pairing has no previously pinned host key. The server SHALL additionally authenticate the transcript and host public key with a pairing-authentication key derived from the fragment using a dedicated HKDF label. The signaling service SHALL receive neither that key nor enough material to calculate it. The client SHALL verify the pairing authenticator, then the host-key signature, and SHALL atomically store the verified host public key together with the newly enrolled device credential.

#### Scenario: Pairing authenticator verified before host-key signature

- **WHEN** a first pairing offer arrives
- **THEN** the client verifies the fragment-derived pairing authenticator, then the host-key signature
- **AND** stores the verified host public key atomically with the new device credential

#### Scenario: Signaling cannot derive the pairing authentication key

- **WHEN** the signaling service observes all traffic it routes for a pairing room
- **THEN** it holds neither the pairing-authentication key nor material sufficient to calculate it

### Requirement: Reconnect transport authentication

Reconnect SHALL send a fresh client nonce before the server creates its offer. The client SHALL require the transcript to contain that exact nonce and SHALL verify the signature with the host public key pinned during pairing. A host-key mismatch, missing, duplicate, or changed fingerprint, stale transcript, repeated offer id, wrong origin, server, or scope, unsupported algorithm, or invalid signature SHALL fail the generation.

#### Scenario: Nonce must match

- **WHEN** the received transcript does not contain the exact nonce the client sent for this attempt
- **THEN** the generation fails

#### Scenario: Tampered transcript field fails the generation

- **WHEN** a signaling relay substitutes a fingerprint, host key, nonce, scope, origin, server id, generation id, expiry, or signature
- **THEN** the generation is rejected before any pairing or reconnect credential is released

#### Scenario: Two-peer proxying is impossible

- **WHEN** an adversarial signaling relay attempts to authenticate two separate WebRTC peers and proxy a pairing or reconnect session
- **THEN** it fails
- **AND** its only successful forwarding path preserves the server-authenticated DTLS endpoint end to end

### Requirement: No data before transport authentication

No approval response, match code, device public key, device challenge signature, connection ticket, UI bundle, host context beyond the non-secret bootstrap record, application frame, clipboard content, or terminal data SHALL cross a WebRTC data channel until transport authentication succeeds. The UI bundle and full host context SHALL additionally require a consumed connection ticket on that peer. The signaling service MAY replay, reorder, replace, or suppress signaling messages only to cause a bounded visible connection failure, and SHALL NOT obtain an authenticated plaintext position between the client and server.

#### Scenario: Nothing released to an unauthenticated transport

- **WHEN** transport authentication has not yet succeeded
- **THEN** no approval, match code, device key material, ticket, bundle, host context, application frame, clipboard content, or terminal data is sent on any data channel

#### Scenario: Hostile signaling causes only denial of service

- **WHEN** signaling replays, reorders, replaces, or suppresses messages
- **THEN** the result is a bounded visible connection failure, not plaintext observation or mutation

### Requirement: Host key pinning and rotation

The pinned host key SHALL be part of the device credential, not a profile label or signaling record. Host-key rotation SHALL be an explicit trust reset requiring a new pairing ceremony. Restoring or cloning server state SHALL preserve the host key or deliberately rotate server identity and invalidate prior device trust.

#### Scenario: Pinned host-key mismatch requires re-pairing

- **WHEN** the host key presented on reconnect does not match the key pinned for this device
- **THEN** the client shows a server identity change and requires explicit re-pairing
- **AND** it does not silently trust the replacement key

#### Scenario: Restored server state keeps or resets identity

- **WHEN** server state is restored or cloned
- **THEN** the host key is preserved, or server identity is deliberately rotated and prior device trust is invalidated

### Requirement: Exposure is explicit and administrator-controlled

Servers SHALL NOT be remotely reachable until an administrator enables exposure, either through **Expose this server…** on a client host, through the embedded server's **Automatically expose server on startup** setting, or through the standalone server's explicit `--expose` configuration. The setting and `--expose` each count as the administrator's standing decision for that data root. The setting SHALL default to off. Exposure SHALL connect the server to an authenticated WebRTC signaling endpoint before advertising a pairing URL, except as a standalone startup with unreachable signaling allows, apply the explicit approval policy, generate a short-lived pairing URL and QR code, display exposure expiry, signaling and relay health, paired devices, and live connections, and allow the administrator to generate another pairing URL, revoke a device, or stop exposure. Hosted pairing links SHALL take the form `<app-server>/?s=<session-id>&hostName=<optional>#<secret>`. `<app-server>` is the configured App Server origin, `https://app.terminay.com` by default. The session origin produced from the configured Session Server template remains the WebRTC peer, and `hostName` is a non-secret default label from the exposing machine. Direct pairing links SHALL take the form `https://<direct-origin>/v1/?hostName=<optional>#<secret>`, where the direct origin is the server's own signaling listener.

#### Scenario: Server is unreachable before exposure

- **WHEN** neither an administrator nor the standalone configuration has enabled exposure
- **THEN** the server is not remotely reachable

#### Scenario: Standalone exposure at startup

- **WHEN** a standalone server starts with `--expose` naming one or more modes
- **THEN** it registers each mode's pairing room and reconnect host before readiness reports a pairing URL

#### Scenario: Signaling is unreachable at standalone startup

- **WHEN** a standalone server starts with `--expose` while a mode's signaling endpoint cannot be reached or does not answer
- **THEN** the server keeps running and reports readiness
- **AND** it reports the pairing URL it is registering and keeps trying until it succeeds or exposure is stopped
- **AND** a runtime request to expose, and Desktop exposure, still fail and report the error

#### Scenario: Signaling refuses a standalone registration at startup

- **WHEN** the signaling endpoint answers a startup registration with a refusal
- **THEN** exposure fails closed and startup reports the failure

#### Scenario: Desktop exposure at startup

- **WHEN** Terminay Desktop starts with **Automatically expose server on startup** enabled
- **THEN** after the workspace window is shown, the embedded server is exposed exactly as if the administrator had selected **Expose this server…**
- **AND** a failure to expose is reported through remote-access status and does not block startup
- **AND** the administrator can stop exposure from the connections menu for that session without changing the setting

#### Scenario: Desktop startup with the setting off

- **WHEN** Terminay Desktop starts with **Automatically expose server on startup** off, which is the default
- **THEN** the embedded server is not exposed until the administrator selects **Expose this server…**

#### Scenario: Host registers before pairing is advertised

- **WHEN** a server is exposed
- **THEN** it registers the fragment-derived pairing room (`host-ready`) and its server host key before it is reachable for pairing or reconnect

#### Scenario: Create pairing link while exposed

- **WHEN** the administrator selects **Create pairing link** while the server is already exposed
- **THEN** a new one-time fragment is minted and that room is registered
- **AND** a pairing room a client has already joined is not re-shown

#### Scenario: Stopping exposure preserves local work

- **WHEN** the administrator stops exposure
- **THEN** pairing and reconnect are blocked
- **AND** Local Desktop use and server-owned work continue running

#### Scenario: Pairing link names the configured manager

- **WHEN** a server whose App Server is `https://app-pr123.dev.terminay.com` creates a hosted pairing link
- **THEN** the link is on `https://app-pr123.dev.terminay.com` and not on `https://app.terminay.com`

### Requirement: Host claim requires proof of the registered host key

A later host claim for the same session SHALL prove possession of the same private server host key. A different key SHALL NOT replace a live registration, and exposure SHALL fail closed when a different key is already registered for that session.

#### Scenario: Second host cannot take over

- **WHEN** a second host that knows only the session origin attempts to register as the reconnect host
- **THEN** it cannot replace the registered reconnect host

#### Scenario: Exposure fails closed on key conflict

- **WHEN** a host attempts exposure for a session whose registration holds a different host key
- **THEN** exposure fails closed

### Requirement: Pairing room lifecycle and QR rotation

A pairing room SHALL be one-time and short-lived. Exposure and the signed reconnect host (`device-host-ready`) SHALL stay up until the administrator stops exposure. Pairing-room expiry, pairing-socket close, or minting a replacement QR SHALL NOT close live WebRTC peers or unregister the reconnect host. The exposing host SHALL refresh `device-host-ready` before that registration expires. When a pairing room is within seconds of expiry, or after a pairing client has connected, Desktop SHALL mint a replacement room and visibly refresh the QR card without disconnecting live clients or dropping reconnect availability. A standalone server SHALL mint a pairing room on request however long ago the previous one expired, without a restart. A server whose exposure has been stopped or shut down SHALL NOT be re-exposed by a room replacement.

#### Scenario: QR left on screen stays live

- **WHEN** a pairing room approaches expiry while its QR is displayed
- **THEN** a replacement room is minted and the QR card visibly refreshes
- **AND** live clients stay connected and reconnect availability is retained

#### Scenario: New pairing URL preserves existing state

- **WHEN** the administrator generates another pairing URL
- **THEN** the stable session origin, registered devices, live connections, and server-owned PTYs are unchanged

#### Scenario: Pairing success animation keeps the QR visible

- **WHEN** a browser completes pairing
- **THEN** the QR stays visible while a checkmark draws over it and the modal then closes
- **AND** the QR does not vanish or become a preparing message while that overlay runs

#### Scenario: Exposing long after startup

- **WHEN** a standalone server started without `--expose` has been running longer than a pairing room lives and the administrator selects **Expose this server…**
- **THEN** the server is exposed and advertises a fresh pairing URL without a restart

#### Scenario: New pairing link after a standalone host slept

- **WHEN** an exposed standalone server's machine sleeps for longer than its pairing room and reconnect availability last and the administrator then creates a pairing link
- **THEN** a fresh pairing URL is advertised without a restart

#### Scenario: Exposure toggled after a standalone host slept

- **WHEN** an exposed standalone server's machine sleeps that long and the administrator then turns exposure off and on
- **THEN** the server is exposed with a fresh pairing URL without a restart

#### Scenario: Stopped exposure stays stopped

- **WHEN** a server's exposure has been stopped or shut down and a replacement room is requested
- **THEN** no room is minted and the server is not exposed

### Requirement: Uniform exposure for embedded and standalone servers

The same exposure model SHALL apply to an embedded Local server and to standalone `terminay-server`. Both SHALL provision a stable hosted session origin from the configured Session Server template through one shared server-owned implementation, persist it in the data root, and reuse it across restarts while it still matches the configured template. A persisted origin that does not match the configured template SHALL be replaced by a newly minted one. Desktop and the CLI SHALL both start the server-owned hosted pairing host, registering the fragment-derived pairing room and the signed reconnect host before a pairing URL is advertised (except at a standalone startup with unreachable signaling), and SHALL accept authenticated application transports on the `application` data channel. Desktop SHALL always serve the built server UI archive; the standalone server SHALL serve the UI archive that its distribution bundles.

#### Scenario: Standalone server exposes identically

- **WHEN** standalone `terminay-server` is exposed
- **THEN** it registers the pairing room and signed reconnect host in the same way Desktop does

#### Scenario: Session origin survives restart

- **WHEN** a standalone server restarts against the same data root
- **THEN** it advertises the same session origin and saved devices reconnect without pairing again

#### Scenario: Changing the Session Server mints a new origin

- **WHEN** a server restarts with a Session Server template that its persisted session origin does not match
- **THEN** it mints and persists a new session origin from the configured template and advertises only that origin

#### Scenario: CLI serves the UI archive when configured

- **WHEN** a client pairs with a standalone server whose distribution bundles the UI archive
- **THEN** the CLI serves that archive to the client

### Requirement: Direct self-hosted signaling exposure

A standalone server MAY expose through a direct signaling endpoint that it serves itself at `/signal` on its own HTTPS origin, in addition to or instead of the hosted relay. The direct endpoint SHALL be data-blind: it routes signaling frames by type between exactly one registered host and admitted clients and SHALL NOT parse, store, or act on transcripts, offers, or credentials. The listener SHALL present a self-signed certificate generated into the data root, and clients SHALL NOT treat that certificate as authentication of the server; the server host key signature over the transport transcript SHALL remain the only authentication of the endpoint, exactly as for the hosted relay. Every credential invariant of hosted exposure SHALL apply unchanged to direct exposure: pairing token, device key, challenge, ticket, approval, UI archive, and host context cross only transport-authenticated data channels. Direct and hosted exposure SHALL share one server host key, one device registry, and one approval queue.

#### Scenario: Direct pairing is transcript-authenticated

- **WHEN** a client joins a direct pairing room and receives an offer
- **THEN** it verifies the host-key signature and DTLS fingerprints in the transcript before any credential or data crosses
- **AND** the TLS certificate of the signaling listener plays no part in that decision

#### Scenario: Signaling endpoint is data-blind

- **WHEN** a frame reaches the direct endpoint
- **THEN** the endpoint forwards it by type to the matching peer and retains nothing beyond routing state

#### Scenario: One identity across modes

- **WHEN** a device pairs through the direct endpoint and later reconnects through the hosted relay, or the reverse
- **THEN** the same server host key and device registration are used and no second pairing is required

#### Scenario: Direct endpoint compromise is bounded

- **WHEN** an attacker controls the network path to the direct endpoint
- **THEN** they can only deny service or relay opaque DTLS packets to the authenticated host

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

### Requirement: Server identity reset

The exposing host SHALL offer **Reset server identity** on Desktop and as the standalone `reset-identity` command. It SHALL generate a new server host key, revoke every registered device, close every live remote connection, and require a new pairing ceremony on each device. It SHALL require an explicit confirmation naming the number of devices that will lose trust.

#### Scenario: Reset invalidates prior trust

- **WHEN** the administrator confirms **Reset server identity**
- **THEN** a new host key is in use, all devices are revoked, and every reconnect shows a server identity change requiring re-pairing

#### Scenario: Reset stays in effect after the exposure is replaced

- **WHEN** the administrator resets server identity while the server is exposed
- **THEN** every device is still revoked after the host replaces its exposure under the new host key, and none can sign in

#### Scenario: Reset before the server is exposed

- **WHEN** the administrator resets server identity on a host that has paired devices but has not exposed the server since it started
- **THEN** every saved device is revoked and saved as revoked, and none can sign in once the server is exposed

### Requirement: Protected host key storage

On Desktop the private server host key SHALL be stored through the same OS-protected storage that holds device credentials and SHALL NOT be written in plaintext. When OS-protected storage is unavailable, exposure SHALL be refused rather than falling back to a plaintext key. The standalone server SHALL store the key with owner-only permissions in the data root and SHALL document that the data root is the trust boundary.

#### Scenario: Desktop without protected storage cannot expose

- **WHEN** OS-protected storage is unavailable on Desktop
- **THEN** exposure fails with a visible reason and no plaintext host key is written

### Requirement: Ticket bound to its peer

A connection ticket SHALL be usable only on the WebRTC peer whose authenticated data channel received it. Presenting a ticket on a different peer SHALL fail and SHALL consume the ticket.

#### Scenario: Ticket replayed on another peer

- **WHEN** a ticket issued to one peer is presented on a second peer's control channel
- **THEN** application authentication fails on the second peer and the ticket is spent

### Requirement: Bounded handshakes

The host SHALL accept at most one in-progress handshake per pairing room and at most one per device session, and at most four in-progress handshakes across all rooms and sessions. Joins beyond those bounds SHALL be refused without retiring an existing handshake. A handshake that has not completed transport authentication and ticket consumption within 60 seconds SHALL be closed. A ticket spent on a summary SHALL complete the handshake as one spent on an application does.

#### Scenario: Join beyond the bound

- **WHEN** a fifth concurrent join arrives
- **THEN** it is refused and the four in-progress handshakes continue

#### Scenario: Summary completes a handshake

- **WHEN** a peer spends its ticket on a summary
- **THEN** its handshake slot is free for another join, including one by the same device

### Requirement: Application authentication is answered independently of handshake signaling

The hosted host SHALL consume a connection ticket and answer `application-auth` on the control lane without waiting on any handshake signaling task: offers, answers, and ICE candidates for this or any other peer SHALL NOT delay the reply. A valid ticket presented on the peer that earned it SHALL be answered within 5 seconds of arrival on a healthy host. Ordering between a device's previous live peer and its replacement SHALL be kept per device only.

#### Scenario: Slow ICE on another peer does not delay authentication

- **WHEN** a handshake for another peer is waiting on an ICE candidate that never settles
- **THEN** a valid `application-auth` on an authenticated peer is still answered and its workspace attaches

#### Scenario: Late candidates on the same peer do not delay authentication

- **WHEN** the client keeps trickling ICE candidates after its lanes opened and then sends `application-auth`
- **THEN** the reply does not wait for those candidates to be applied

#### Scenario: Replacement stays ordered per device

- **WHEN** two peers for the same device consume tickets in quick succession
- **THEN** the earlier one is retired and cleaned up before the later one attaches, and peers for other devices are unaffected

### Requirement: Opening a hosted pairing link

Opening the advertised hosted pairing URL SHALL land on `app.terminay.com`. The manager SHALL consume the fragment in memory and strip query and hash from the visible URL and history, then ask whether to **Save and connect** with an optional title prefilled from `hostName` or the session id. Cancel SHALL discard the pairing material and save no profile. Confirm SHALL save or update the manager profile with that title, keep `https://app.terminay.com` as the top-level document, and load the reconstructed session pairing URL (`https://<session-id>.terminay.com/v1/#…`) in a fullscreen iframe without storing the fragment. The framed session origin SHALL perform enrollment: WebRTC, device key, enrollment request, match-code display while awaiting host approval, and workspace install, loading and saving that origin's device credential through the manager vault.

#### Scenario: Cancel saves nothing

- **WHEN** the user cancels the **Save and connect** prompt
- **THEN** the pairing material is discarded and no manager profile is written

#### Scenario: Confirm frames enrollment without leaving the manager

- **WHEN** the user confirms **Save and connect**
- **THEN** the profile is saved and the reconstructed session pairing URL is framed
- **AND** the top-level document remains `https://app.terminay.com`

#### Scenario: Fragment is stripped from the visible URL

- **WHEN** the manager consumes the pairing fragment
- **THEN** query and hash are removed from the visible URL and history and the fragment is never stored

### Requirement: First-party session-origin enrollment

A first-party visit to `https://<session-id>.terminay.com/v1/#<secret>` SHALL enroll at the session origin using session-origin IndexedDB and SHALL NOT use the manager vault. **Open in new tab** SHALL use a first-party session document that stores its device key in session-origin IndexedDB. Direct and framed credentials for the same origin SHALL be separate.

#### Scenario: Direct session URL enrolls first-party

- **WHEN** the user opens a session-origin `/v1/` pairing URL directly
- **THEN** enrollment occurs at that origin with session-origin IndexedDB

#### Scenario: New-tab credential is separate from the vault

- **WHEN** the user chooses **Open in new tab** from the manager
- **THEN** the resulting first-party document stores its own device key and does not share the manager vault

### Requirement: Pairing URLs are single-use

A complete pairing URL SHALL NOT be usable again. Opening the saved profile or the stable session origin later SHALL use the registered browser device identity. A later **Create pairing link** SHALL advertise a new fragment, and scanning or pasting a previous code SHALL be rejected as already used.

#### Scenario: Consumed pairing URL is rejected

- **WHEN** a user scans or pastes a pairing code that has already been consumed
- **THEN** it is rejected as already used

#### Scenario: Later access needs no pairing URL

- **WHEN** the user opens the saved profile or the stable session origin after enrollment
- **THEN** the registered browser device identity is used and no pairing URL is required

### Requirement: PWA add-connection flow

`https://app.terminay.com` SHALL list the manager profiles stored in that browser and SHALL offer **Add server**, which leads to a page to scan the pairing QR with the device camera, choose a photo of that QR, or paste a pairing URL. The PWA SHALL validate the URL, accepting manager-origin hosted links and session-origin `/v1/` links, then use the same **Save and connect** prompt as opening the link in a browser. Confirm SHALL frame the reconstructed session pairing URL without leaving `app.terminay.com`. Opening a saved profile SHALL load that stable session origin in the same fullscreen iframe, where the session authenticates with the vaulted device key and reconnects.

#### Scenario: QR scan uses the same save prompt

- **WHEN** the user scans or pastes a pairing URL inside the PWA
- **THEN** the same **Save and connect** prompt appears and enrollment is framed without leaving `app.terminay.com`

#### Scenario: Saved profile reconnects from the vault

- **WHEN** the user opens a saved manager profile
- **THEN** its stable session origin is framed and the session authenticates with the vaulted device key

### Requirement: Returning to the manager list

**Back to connections** SHALL return to the manager list without navigating `window.top`. From a connected workspace this action SHALL be **Switch connections** and **File → Disconnect**. Desktop SHALL omit **Switch connections** because its connection menu lists every remembered profile. Returning to the manager list SHALL unload the iframe.

#### Scenario: Returning unloads the framed session

- **WHEN** the user chooses **Back to connections** or **Switch connections**
- **THEN** the manager list is shown, the iframe is unloaded, and `window.top` is not navigated

#### Scenario: Desktop has no switch action

- **WHEN** a Desktop client displays its connection menu
- **THEN** **Switch connections** is absent and every remembered profile is listed

### Requirement: Missing framed device identity

If the framed session has no valid device identity, that session page SHALL use a server invite if the manager holds one for its origin, and otherwise SHALL ask for a fresh pairing URL. An identity the server revoked SHALL NOT be replaced by an invite until the user chooses **Forget**. The manager profile SHALL remain until the user chooses **Forget**, which SHALL also delete that origin's vault slot.

#### Scenario: Invalid identity requests re-pairing

- **WHEN** a framed session finds no valid device identity
- **THEN** the session page asks for a fresh pairing URL and the manager profile is retained

#### Scenario: Forget clears the vault slot

- **WHEN** the user forgets a manager profile
- **THEN** the profile and that origin's vault slot are both deleted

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

### Requirement: Framed session presentation and permissions

The PWA SHALL show at most one framed session; opening another connection SHALL replace that iframe. Clipboard and microphone messages SHALL require a user gesture in the manager or in the iframe surface that requested them. The iframe `allow` list MAY include clipboard and microphone and SHALL NOT include camera; camera SHALL stay on the manager for QR scan. The manager SHALL pin the titlebar and session iframe to the visual viewport while text is being edited in the session, including when the iOS keyboard is visible, and to fill its own page from the top otherwise, without using the browser's visual viewport figures. A newly loaded session SHALL count as not editing until the user touches a text field in it. The manager SHALL send its own layout geometry to the session only while the session asks for it. The session iframe SHALL be presented with the iframe below the titlebar and the workspace inside it not adding `env(safe-area-inset-top)` again. Session and workspace script SHALL NOT assign `window.top` or use `target="_top"`; `target="_blank"` MAY open a first-party tab.

#### Scenario: One framed session at a time

- **WHEN** the user opens another connection while a session is framed
- **THEN** the existing iframe is replaced

#### Scenario: Camera stays on the manager

- **WHEN** a framed session requests camera access
- **THEN** it is not granted through the iframe `allow` list, and QR scanning happens on the manager

#### Scenario: Viewport pinning with the iOS keyboard

- **WHEN** the iOS software keyboard is visible over a framed session
- **THEN** the titlebar and session iframe stay pinned to the visual viewport

#### Scenario: A stale viewport offset

- **WHEN** no text is being edited and the browser still reports a visual viewport offset
- **THEN** the session iframe starts at the top of the page

#### Scenario: Manager geometry is requested

- **WHEN** the framed session has not asked for layout geometry, or has withdrawn its request
- **THEN** the manager sends none

### Requirement: iOS PWA storage isolation

An iOS Home Screen PWA SHALL have storage isolated from Safari. Pairing in Safari SHALL NOT populate the PWA vault, and pairing in the PWA SHALL NOT populate Safari.

#### Scenario: Safari pairing does not reach the PWA

- **WHEN** a device pairs in Safari and the user then opens the installed PWA
- **THEN** the PWA vault holds no credential for that origin

### Requirement: Desktop pairing journey

Terminay Desktop **Add connection** SHALL accept the same pairing URL as the browser, including hosted `https://app.terminay.com/?s=…#…` links. The privileged connection host SHALL never treat `app.terminay.com` as the server: it SHALL read the session id from `s`, the one-time secret from the fragment, and the default profile label from `hostName` when present. For a hosted link it SHALL join the pairing room with the fragment-derived join credential, verify the pairing transport transcript, and run the device-enroll exchange and match-code display on the transport-authenticated `api` and `control` data channels; it SHALL NOT send the pairing token, device key, challenge signature, or ticket in any HTTP request to the session origin. It SHALL keep the device key and the verified host key in OS-protected storage, save the remote profile as the session origin plus that label, and open the selected server's verified workspace bundle in a sandboxed window. HTTP device endpoints SHALL be used only against a loopback local-UI origin.

#### Scenario: Desktop never enrols against the manager origin

- **WHEN** Desktop accepts a hosted pairing URL
- **THEN** it pairs against the reconstructed stable session origin and never against `app.terminay.com`

#### Scenario: Desktop enrols on the authenticated channel

- **WHEN** Desktop pairs with a hosted link
- **THEN** every enrollment message travels on a data channel whose offer transcript Desktop verified, and no request reaches the session origin over HTTPS

#### Scenario: Secrets stay in the privileged host

- **WHEN** a Desktop renderer is bound to a remote connection
- **THEN** it receives an opaque authenticated byte endpoint and non-secret profile identity
- **AND** pairing secrets and private device keys remain in the privileged connection host

### Requirement: Reconnect sequence

Reconnect SHALL proceed in order: the user opens a stable session origin directly, selects its PWA manager profile, or opens its Desktop profile; the client sends a fresh connection nonce, receives the WebRTC offer and authenticated transport transcript, and verifies that transcript with the host key pinned for this device; only after transport authentication the server sends a short-lived challenge containing the server identity, session origin, device id, nonce, and expiry; the client signs the challenge with its device private key; the server verifies the signature with the registered public key and checks expiry and revocation state; the server issues a short-lived, single-use connection ticket bound to that authenticated device and WebRTC peer; and the client opens the application transport and resumes workspace and terminal subscriptions from confirmed revisions and sequence positions. A terminal subscription SHALL resume from the position the display actually rendered or SHALL request a fresh presentation; no component SHALL supply a remembered cursor of its own on either side of the transport.

#### Scenario: Challenge follows transport authentication

- **WHEN** transport authentication has not completed
- **THEN** the server does not send the device challenge

#### Scenario: Revoked device fails the challenge check

- **WHEN** a revoked device signs the challenge correctly
- **THEN** the server rejects it on revocation state and issues no connection ticket

#### Scenario: Subscriptions resume from confirmed positions

- **WHEN** the application transport opens after a reconnect
- **THEN** workspace and terminal subscriptions resume from confirmed revisions and sequence positions

#### Scenario: Terminal resume states an explicit cursor

- **WHEN** a terminal subscription resumes after a reconnect
- **THEN** it names the position the display rendered or requests a fresh presentation, and no remembered cursor is substituted for it

### Requirement: Durable reconnect registration

Standalone `terminay-server` SHALL keep a device-authentication signaling session (`device-host-ready`) for the stable session origin while the process is exposed. Signaling SHALL accept that registration only when the host proves possession of the same server host key registered for that origin. Opening that origin later SHALL join with `device-join` and then prove the browser device key to that server. Pairing rooms SHALL remain one-time and SHALL NOT be reused for reconnect. The device private key SHALL be the only durable browser authentication secret; connection tickets SHALL exist only for individual connection attempts.

#### Scenario: Knowing the hostname is not enough

- **WHEN** a party knows only the public session hostname
- **THEN** it cannot become the WebRTC host for that session

#### Scenario: Fragment cannot be reused for reconnect

- **WHEN** a pairing fragment has been consumed
- **THEN** reconnect cannot use it and proceeds by device key instead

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

### Requirement: Manager profile store contents

The manager profile store SHALL contain only a label, the canonical stable session origin, and created and last-opened timestamps. The manager SHALL accept hosted pairing URLs on `app.terminay.com` and session-origin `/v1/` URLs and SHALL store only the reconstructed stable session origin as the bookmark. A non-secret `hostName` query MAY supply the default local label. Opening or pasting a pairing URL SHALL ask **Save and connect** before that bookmark is written, and the user MAY set a title there. The manager SHALL reject URL credentials, unsupported schemes, and any query other than `s`, `hostName`, and `pairingExpiresAt`. It SHALL never store the pairing fragment or complete pairing URL.

#### Scenario: Unsupported query is rejected

- **WHEN** a pairing URL carries a query field other than `s`, `hostName`, or `pairingExpiresAt`
- **THEN** the manager rejects it

#### Scenario: URL credentials are rejected

- **WHEN** a pasted URL contains userinfo credentials or an unsupported scheme
- **THEN** the manager rejects it

#### Scenario: Fragment never enters storage

- **WHEN** a bookmark is written from a pairing URL
- **THEN** only the reconstructed stable session origin, label, and timestamps are stored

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

### Requirement: Server-bundled workspace delivery

The server distribution SHALL contain the complete responsive workspace UI and its matching application-protocol client. The stable session origin of a browser session's primary connection SHALL authenticate the device, obtain that server's bundle through the WebRTC asset lane, validate its declared contract and resource bounds, and launch it under that same origin as the session's one workspace UI. A server attached to that session SHALL authenticate the device and carry application traffic without delivering a bundle. `app.terminay.com` SHALL contain the connection manager only; Desktop and browser hosts SHALL NOT supply another workspace implementation or interpret feature-level application messages.

#### Scenario: Bundle launches at the session origin

- **WHEN** a device authenticates to the stable session origin of its primary connection
- **THEN** that server's bundle is transferred over the asset lane, validated, and launched under that same origin

#### Scenario: Hosts do not interpret application messages

- **WHEN** a host shell relays application traffic
- **THEN** it does not interpret feature-level application messages or supply an alternative workspace

#### Scenario: Attached server delivers no bundle

- **WHEN** a server is attached to an existing session
- **THEN** it authenticates the device and carries application traffic, and transfers no bundle

### Requirement: Connecting-surface progress reporting

The session-origin connecting surface SHALL keep the five-dot loading indicator visible while signaling and archive transfer run. Once the archive start record names `compressedBytes`, it SHALL show a progress bar for total compressed megabytes, bytes already cached for that exact bundle, bytes received on this transfer, and percent complete. A complete cached archive for the same `bundleId` SHALL be reused, with the bar reporting the cached size instead of repeating the download. Pairing PIN entry and connection errors SHALL hide the spinner and bar.

#### Scenario: Progress bar appears with byte totals

- **WHEN** the archive start record names `compressedBytes`
- **THEN** the surface shows total compressed megabytes, cached bytes, received bytes, and percent complete

#### Scenario: Cached bundle is reused

- **WHEN** a complete cached archive exists for the same `bundleId`
- **THEN** it is reused and the bar reports the cached size rather than repeating the download

#### Scenario: Errors and PIN entry hide progress chrome

- **WHEN** pairing PIN entry is shown or a connection error occurs
- **THEN** the spinner and progress bar are hidden

### Requirement: Closed host-context schema

`/api/host-context` SHALL be a closed host-context schema. Display names SHALL travel on the pairing URL and session-host `hostName` and SHALL NOT be carried as extra host-context fields.

#### Scenario: Display name is not a host-context field

- **WHEN** a client obtains host context
- **THEN** the response carries only the closed schema and no extra display-name fields

### Requirement: Data channel chunking and fragmentation

WebRTC DataChannel payloads SHALL stay within the negotiated SCTP maximum message size. The UI archive SHALL be transferred as acknowledged binary chunks of at most 64 KiB on the `asset` and `assets` lanes, with at most four unacknowledged chunks in flight. Archive transfer failures SHALL send typed JSON `asset:bundle-error` with a reason of `cancelled`, `timeout`, `unavailable`, `invalid-request`, or `internal`, and SHALL NOT take down the host process. An application frame above the negotiated maximum message size SHALL travel as ordered fragments that the receiving peer reassembles into the original frame before any feature sees it. A fragment SHALL carry its own `TRMF` magic, format version, transfer id, index, and count; frames that already fit SHALL never be fragmented. A receiver SHALL reassemble at most four concurrent transfers and SHALL evict the oldest when a newer one starts, SHALL never buffer more than its frame limit for one transfer, and SHALL fail the lane closed on a fragment that is out of order, over budget, or of an unsupported version.

#### Scenario: Large query answers complete remotely

- **WHEN** a folder task scan, Git diff, or other large query answer exceeds the SCTP maximum message size
- **THEN** it is fragmented, reassembled, and delivered exactly as it is locally

#### Scenario: Abandoned transfer cannot accumulate

- **WHEN** a sender abandons a transfer mid-frame and new transfers start
- **THEN** the receiver evicts the oldest of at most four concurrent transfers

#### Scenario: Malformed fragment fails the lane closed

- **WHEN** a fragment arrives out of order, over budget, or with an unsupported version
- **THEN** the lane fails closed

#### Scenario: Archive failure is typed and survivable

- **WHEN** archive transfer fails
- **THEN** a typed `asset:bundle-error` JSON message is sent and the host process stays up

### Requirement: Refused sends fail narrowly

A send the channel still refuses SHALL fail only the request that produced it: the server SHALL answer that query with a `resource` error while the session, its subscriptions, and its terminals stay live. Terminal and state lanes carry stream positions and event revisions, so a refused frame there SHALL be terminal for the connection rather than silently desynchronising a client. A send that would exceed the negotiated SCTP maximum SHALL never abort Electron.

#### Scenario: Oversized query answer returns a resource error

- **WHEN** a query answer cannot be sent on the channel
- **THEN** that query returns a `resource` error and the session, subscriptions, and terminals stay live

#### Scenario: Refused terminal frame ends the connection cleanly

- **WHEN** a frame on a terminal or state lane is refused
- **THEN** the connection is failed rather than silently desynchronised

### Requirement: Single connection generation per mounted workspace

The stable session origin SHALL own one WebRTC connection generation per connection it holds. Network loss on a connection SHALL keep that server's PTYs and work running. The browser SHALL show reconnecting state for that connection, create a fresh authenticated generation, restore its subscriptions, and enable its input only after hydration completes, leaving the window's other connections untouched. The session host SHALL create one generation per connect attempt per connection, shared by pairing or saved-device signaling, bundle install where it applies, and that connection's application `connect`. The workspace SHALL NOT start a second signaling join, peer, or ticket for the same attempt. A `closed` event from a retired generation SHALL NOT start a parallel connect. Automatic recovery, **Retry connection**, document resume, and the initial connect SHALL share one in-flight attempt per connection.

#### Scenario: Input stays disabled until hydration

- **WHEN** a replacement generation for one connection is still hydrating
- **THEN** reconnecting state is shown for that connection and its terminal input remains disabled

#### Scenario: Retired generation cannot fork a connect

- **WHEN** a retired generation emits `closed`
- **THEN** no parallel connect attempt starts

#### Scenario: One connection's loss leaves the others alone

- **WHEN** one connection in a window loses its generation
- **THEN** the window's other connections keep their generations, subscriptions, and input

### Requirement: One live connection per device

Each server SHALL hold at most one live connection per device, so one device MAY hold one live connection to each of several servers at once. A replacement peer for a device SHALL be accepted only after it has completed transport authentication and consumed a valid connection ticket; the host SHALL then close the previous peer and complete its server-side connection cleanup before attaching the replacement to the workspace. A `device-join`, offer, or answer that has not yet authenticated SHALL NOT close, mute, or disturb the device's existing live peer. A superseded connection SHALL never outlive, mute, or tear down the resources of the connection that replaced it. Closing a connection SHALL release only what that exact connection owns — its terminal attachments, subscriptions, leases, and checkpoints — and never state belonging to another connection from the same device or to that device's connection to another server. Device identity SHALL govern authentication, permissions, and revocation, and SHALL NOT govern connection lifetime.

#### Scenario: Rejoin replaces the previous peer

- **WHEN** the same device joins the same server again and its replacement peer consumes a valid ticket
- **THEN** the previous peer is closed and cleaned up before the replacement attaches to the workspace

#### Scenario: Unauthenticated join leaves the live peer alone

- **WHEN** a `device-join` for a live device arrives but the joiner never authenticates
- **THEN** the live peer stays connected and its terminal output continues

#### Scenario: Late failure of a superseded connection is inert

- **WHEN** a superseded connection fails at any later time
- **THEN** the replacement's live stream, leases, and checkpoints are unaffected

#### Scenario: Second tab takes over

- **WHEN** the workspace is opened in a second tab at the same session origin
- **THEN** that reconnect takes the connection over and the first tab shows reconnecting
- **AND** separate devices, Desktop windows, Local connections, and that device's connections to other servers are unaffected

### Requirement: Explicit generation liveness signals

Generation liveness SHALL use explicit signals only. A generation SHALL fail, exactly once, when the peer or ICE connection reports `failed` or `closed`; the ICE `disconnected` grace period expires, where grace starts only when the peer is also not `connected`; a required lane (`control`, `application`, `terminal`, `assets`) leaves `open` after the handshake; the application-protocol reader ends; or the heartbeat bound is exceeded. Traffic patterns SHALL NOT be a liveness signal: quiet PTY output, hydration bursts, and outbound pauses SHALL never be classified, inferred from, or acted on.

#### Scenario: ICE blip while the peer stays connected is ignored

- **WHEN** ICE reports `disconnected` while `connectionState` remains `connected`
- **THEN** the generation is kept and live terminal output continues

#### Scenario: Grace expiry replaces the generation once

- **WHEN** the peer reports `disconnected`, or ICE reports `disconnected` while the peer is also not `connected`
- **THEN** the generation either recovers inside grace or is replaced once without a page reload

#### Scenario: A connection the server ends releases its peer

- **WHEN** the server ends a hosted peer's application connection, as when its heartbeat bound is exceeded, and no lane reports that it closed
- **THEN** the peer is closed within the ICE recovery grace period and stops counting as one of its device's live windows
- **AND** the connection is reported as disconnected

#### Scenario: Quiet output is not a failure

- **WHEN** a terminal produces no output for minutes
- **THEN** no traffic-pattern inference is made and the generation stays live

### Requirement: Heartbeat liveness

Liveness SHALL be proven by a heartbeat. The workspace client SHALL send an application-protocol ping every 10 seconds on the live generation and the server SHALL answer on the same lane. Two consecutive missed responses SHALL retire the generation and start recovery. The server SHALL close any connection with no inbound application frames for 60 seconds, so a half-open transport that never fires a close event is still reaped. A healthy but idle workspace SHALL stay connected on pings alone.

#### Scenario: Idle workspace stays connected

- **WHEN** a workspace is healthy but idle for minutes
- **THEN** the heartbeat alone keeps the connection alive

#### Scenario: Stalled transport is detected and recovered

- **WHEN** a transport stops delivering
- **THEN** a missed ping detects it and recovery completes within the heartbeat bound

#### Scenario: Half-open transport is reaped

- **WHEN** no inbound application frames arrive for 60 seconds
- **THEN** the server closes that connection

### Requirement: Live stream integrity after hydration

Live terminal output SHALL share the binary application lane with command results and later workspace events. Attach snapshots, later PTY bytes, new projects, and new terminals SHALL be the same live stream. A generation that hydrates a checkpoint but cannot decode or deliver later events SHALL be failed rather than connected. A new project or terminal created after hydrate SHALL appear on the remote view only while that generation can still deliver. Data-channel frames SHALL be `ArrayBuffer` bytes before the workspace reads them; a `Blob` SHALL be decoded in order or fail that generation visibly, and SHALL never be dropped.

#### Scenario: Hydrated-but-dead generation is failed

- **WHEN** a generation paints a terminal checkpoint but cannot stream later PTY or workspace events
- **THEN** it is treated as a recoverable transport failure and is not left mounted as connected
- **AND** connection and terminal chrome show reconnecting until the replacement generation hydrates

#### Scenario: Post-hydrate creation appears live

- **WHEN** a new project or terminal is created after hydrate on a live generation
- **THEN** it appears on the remote view

#### Scenario: Blob frames are decoded in order

- **WHEN** a data-channel frame arrives as a `Blob`
- **THEN** it is decoded in order or fails that generation visibly, and is never dropped

#### Scenario: Repeated reconnect cycles recover

- **WHEN** at least three reconnect cycles occur in a row during continuous PTY output
- **THEN** each hydrates a checkpoint and then streams new output within the heartbeat bound

### Requirement: Framed PWA resume

Framed PWA resume SHALL use the same reconnect operation. Hiding, freezing, or restoring the session document SHALL NOT leave a painted workspace whose inbound stream is dead. Returning to `app.terminay.com` with a saved framed session SHALL either restore a live generation or show reconnecting or an error with a deadline. The iframe's reload URL SHALL remain the session bootstrap (`/v1/`) rather than a cache-only `/remote-app/` entry that cannot authenticate. Vault `credential.get` SHALL complete or fail visibly inside the host timeout.

#### Scenario: Backgrounded PWA reconnects on return

- **WHEN** the user backgrounds and returns to the installed PWA
- **THEN** the framed session reconnects or shows a bounded retryable error
- **AND** it does not remain on an indefinite loading mark

#### Scenario: Reload enters the session bootstrap

- **WHEN** a browser refresh or iOS iframe restore occurs
- **THEN** the document enters `/v1/` and runs the session host before the workspace

#### Scenario: Vault lookup is bounded

- **WHEN** the framed session requests a vaulted credential
- **THEN** the request completes or fails visibly inside the host timeout

### Requirement: ICE candidate policy

The exposing host SHALL use the same STUN/TURN configuration advertised to browsers. It SHALL advertise ICE host candidates for every usable local address, including loopback, LAN, and VPN overlay addresses, and SHALL NOT bind ICE to a single interface except when signaling itself is loopback. Link-local addresses SHALL be omitted. Diagnostics SHALL never include those candidate addresses.

#### Scenario: VPN overlay connects without TURN

- **WHEN** a phone is on the same VPN overlay as the exposing Desktop
- **THEN** it connects using host ICE candidates without TURN

#### Scenario: Loopback signaling restricts candidates

- **WHEN** signaling itself is loopback
- **THEN** only 127.0.0.1 is used

### Requirement: One handshake at a time per room or session

Signaling SHALL admit one handshake at a time for a pairing room or device session. A second `client-join` or `device-join` SHALL retire an incomplete handshake, and SHALL NOT close an already-authenticated live peer or mix ICE across two offers.

#### Scenario: Second join retires an incomplete handshake

- **WHEN** a second `client-join` or `device-join` arrives while a handshake is incomplete
- **THEN** the incomplete handshake is retired and ICE is not mixed across two offers

#### Scenario: Authenticated peer is not closed by a new handshake attempt

- **WHEN** a new handshake begins while an authenticated live peer exists
- **THEN** that live peer is not closed by the handshake attempt itself

### Requirement: Recovery scope and revocation

Automatic recovery and **Retry connection** SHALL use the same reconnect operation. An expired or revoked device identity SHALL stop recovery and request pairing. Closing one browser tab or Desktop window SHALL affect only that client connection. Device revocation SHALL affect live and future connections.

#### Scenario: Revoked device stops recovering

- **WHEN** the device identity is expired or revoked
- **THEN** recovery stops and pairing is requested

#### Scenario: Revoking one device leaves others alone

- **WHEN** one device is revoked
- **THEN** that device's connection closes and other devices, Local Desktop, and server-owned PTYs are unaffected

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

### Requirement: Distinct visible failure states

Offline server, signaling failure, relay failure, invalid server identity, invalid bundle, archive transfer failure, and revoked device SHALL be distinct visible errors. An expired or consumed pairing URL SHALL ask the user to generate another one. A missing browser device key SHALL ask for a fresh pairing URL. A revoked device SHALL NOT reconnect until enrolled as a new device. A missing, stale, malformed, replayed, or invalid transport transcript SHALL fail before pairing or device authentication. Failed pairing SHALL leave any PWA manager profile available for retry or forget. Failed reconnect SHALL keep the mounted workspace read-only until recovery or explicit disconnect. Failure SHALL never select another server or terminate server-owned PTYs.

#### Scenario: Each failure class is distinguishable

- **WHEN** a connection fails
- **THEN** the surface distinguishes offline server, signaling failure, relay failure, invalid server identity, invalid bundle, archive transfer failure, and revoked device

#### Scenario: Failed reconnect keeps the workspace read-only

- **WHEN** reconnect fails on a mounted workspace
- **THEN** the workspace stays read-only until recovery or explicit disconnect

#### Scenario: Failure does not switch servers

- **WHEN** any remote-access failure occurs
- **THEN** no other server is selected and no server-owned PTY is terminated

### Requirement: Immutable signed SDP snapshot

The host SHALL sign and signal one immutable SDP snapshot. WebRTC runtime mutation during local-description activation SHALL NOT change the transmitted offer.

#### Scenario: Local-description mutation does not alter the offer

- **WHEN** the WebRTC runtime mutates the local description during activation
- **THEN** the transmitted, signed offer is unchanged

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

### Requirement: Desktop remote-code containment

Remote server code inside Desktop SHALL have no Node integration and no generic preload authority. Desktop SHALL run one workspace bundle per window and reach every server through its own opaque byte endpoint, and that bundle SHALL stay sandboxed and origin-bound regardless of how many connections it holds. Browser private keys SHALL be non-extractable; a first-party session document SHALL bind them to that session origin and a framed PWA session SHALL bind them to the manager vault slot for that exact origin. Full-control remote access SHALL be treated as equivalent to interactive shell access to the Terminay Server that connection reaches.

#### Scenario: Remote bundle has no Node access

- **WHEN** a server bundle runs inside Desktop
- **THEN** it has no Node integration and no generic preload authority

#### Scenario: Keys are non-extractable

- **WHEN** a browser device key is created
- **THEN** it is non-extractable and bound to its origin or vault slot

#### Scenario: Many connections stay inside one sandbox

- **WHEN** a Desktop window holds several server connections
- **THEN** its one bundle stays sandboxed and origin-bound and reaches each server only through that server's byte endpoint

### Requirement: Consistent workspace across clients

Local Desktop, remote Desktop, and browser clients connected to one server SHALL observe that server's same workspace and terminal sessions, whether that server is their primary or an attached connection. Network interruption SHALL reconnect without duplicating PTYs or workspace mutations.

#### Scenario: Same workspace on every client

- **WHEN** Local Desktop, remote Desktop, and a browser connect to one server
- **THEN** they observe that server's same workspace and terminal sessions

#### Scenario: Interruption does not duplicate state

- **WHEN** a network interruption is recovered
- **THEN** no PTY or workspace mutation is duplicated

#### Scenario: Attached and primary see one workspace

- **WHEN** one client holds a server as its primary connection while another holds it as an attached connection
- **THEN** both observe that server's same workspace and terminal sessions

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

### Requirement: Outbound delivery recovers from a peer zero receive window

The WebRTC transport SHALL make progress again when a peer's receive window reopens. When the sender has queued outbound data, nothing in flight, and the peer's last advertised receive window is zero, it SHALL transmit exactly one chunk past that window and arm its retransmission timer, so an acknowledgement carrying the reopened window is elicited. The probe SHALL NOT grow the congestion window from its acknowledgement and SHALL remain bounded by the existing retransmission backoff. Outbound delivery SHALL NOT be permanently deadlocked while the peer connection reports connected and every lane reports open.

#### Scenario: Receiver stops draining

- **WHEN** a peer advertises a zero receive window and the sender has queued data with nothing in flight
- **THEN** the sender transmits one probe chunk and arms its retransmission timer rather than going idle

#### Scenario: Window reopens

- **WHEN** the peer's receive window reopens after it drains
- **THEN** outbound delivery resumes without a reconnect and without replacing the connection generation

#### Scenario: Probe does not inflate the window

- **WHEN** a zero-window probe is acknowledged
- **THEN** the congestion window is not grown from that acknowledgement

### Requirement: Serialized data-channel flush

A data-channel flush SHALL be serialized against re-entry. Because the flush draws from a queue shared by every channel of one association and is reachable from both the send path and the association's own callbacks, a flush already running SHALL NOT be entered again concurrently, so sends on one stream cannot interleave.

#### Scenario: Send during a running flush

- **WHEN** a send is issued while a flush of the shared outbound queue is already running
- **THEN** no second flush loop runs concurrently and sends on each stream stay in order

#### Scenario: Two channels flushing

- **WHEN** sends interleave on two channels of one association
- **THEN** each channel's stream is delivered in order

### Requirement: Ordered hash-pinned runtime patch set

The selected WebRTC runtime SHALL be an artifact built by the governed build from a pinned upstream source with an ordered list of patches. Each patch SHALL be pinned by hash and attested in the artifact's provenance, and the ordering SHALL be part of what is attested. The server SHALL validate the selection against that ordered list at load and SHALL refuse a selection whose patch set, order, hashes, or stated purposes do not match. No stage of that governance SHALL assume a fixed number of patches.

#### Scenario: Selection with an unexpected patch set

- **WHEN** the selected runtime's patch list, order, hashes, or purposes do not match the pinned record
- **THEN** the server refuses the selection at load

#### Scenario: Adding a patch

- **WHEN** a further patch is added to the runtime
- **THEN** the build script, selection record, server validation, and release-readiness check accept the extended ordered list without a fixed-count assumption

#### Scenario: Independent rebuild

- **WHEN** the candidate is rebuilt offline from the pinned source mirror a second time
- **THEN** the archive and every file hash are identical to the first build

### Requirement: Administrator-supplied advertised ICE address

An administrator MAY supply one advertised ICE address, as a host and UDP port, for a server whose reachable address it cannot observe about itself — a server behind a port forward, or inside a container whose network the client cannot route to. When supplied, the server SHALL offer that address as a host candidate on that UDP port in every peer offer and answer, and SHALL confine every candidate it offers to a small published range of consecutive ports beginning at the advertised port, so that forwarding that range forwards all of them.

The range is a budget. Each candidate takes one port from it, so a host with more local addresses than the range has ports SHALL offer fewer of its own addresses than it would unpinned. The advertised address SHALL keep its port regardless: it is the candidate the client can reach, and the reason the option was set. A server given no advertised address SHALL gather and offer candidates exactly as before, on ephemeral ports.

The advertised address SHALL be a literal IPv4 or IPv6 address and a port, never a hostname: a candidate is a destination for a peer's connectivity checks, and a name resolved on the client's machine is not the address the administrator forwarded. The advertised address SHALL NOT be the unspecified address — `0.0.0.0` or the all-zero IPv6 address in any spelling, including `::` and the IPv4-mapped `::ffff:0.0.0.0` — because it names no peer and a candidate carrying it can never pair. A server SHALL refuse to start when the advertised address cannot be parsed as a literal address, when it is the unspecified address, when its port is outside the range a UDP socket can bind, or when that port is already in use, rather than starting with an exposure whose advertised candidate is unreachable.

#### Scenario: The advertised candidate is offered on the advertised port

- **WHEN** a server is exposed with an advertised ICE address
- **THEN** its offer contains a host candidate for that address on that UDP port

#### Scenario: Every offered candidate is inside the published range

- **WHEN** a server is exposed with an advertised ICE address
- **THEN** every candidate it offers uses a port within the published range
- **AND** an administrator who forwarded that range has forwarded all of them

#### Scenario: The advertised candidate keeps its port when the budget is tight

- **WHEN** a host has more local addresses than the range has ports
- **THEN** the advertised candidate is still offered on the advertised port
- **AND** the addresses given up are the server's own, which the client was not reaching

#### Scenario: Reachable from a client that cannot route the server's own address

- **WHEN** a client can reach the advertised address and port but none of the server's gathered addresses
- **THEN** the peer connection completes over the advertised candidate

#### Scenario: No advertised address is unchanged behaviour

- **WHEN** no advertised ICE address is supplied
- **THEN** the server gathers and offers candidates exactly as before
- **AND** its ICE socket uses an ephemeral port

#### Scenario: An unusable advertised address fails at startup

- **WHEN** the advertised address is not a literal address and port, or its port cannot be bound
- **THEN** the server refuses to start and names the advertised address in the failure

#### Scenario: An unspecified or malformed IPv6 advertised address fails at startup

- **WHEN** the advertised address is `[::]:51000`, `0.0.0.0:51000`, or a bracketed string that is not an IPv6 address such as `[1:2:3:4:5:6:7:8:9]:51000`
- **THEN** the server refuses to start and names the advertised address in the failure

### Requirement: An advertised ICE address grants no authority

The advertised ICE address SHALL be a routing hint only. It SHALL NOT affect which host key a peer pins, what a peer accepts as proof of the registered host key, the transport transcript a server signs, the pairing URL, the session origin, or which peers a room admits. A peer SHALL authenticate a connection reached over an advertised candidate by exactly the checks it applies to one reached over a gathered candidate.

#### Scenario: Authentication is unchanged over an advertised candidate

- **WHEN** a peer connects over the advertised candidate
- **THEN** it verifies the server's host key signature over the transport transcript as it does for any other candidate
- **AND** no application data crosses before that verification succeeds

#### Scenario: The advertised address does not appear in pairing material

- **WHEN** a server with an advertised ICE address mints a pairing URL
- **THEN** the URL is the same one it would mint without the advertised address

### Requirement: Consumed pairing links stop admitting new peers

When an enrollment request is approved or denied, the server SHALL rotate or invalidate its one-time pairing room before completing the decision response, independent of client platform or whether the peer later closes normally. A later attempt to use the same link SHALL fail with an error that identifies it as already used or expired and directs the user to generate a fresh link. Rotation SHALL NOT disconnect an authenticated peer that completed enrollment or existing paired-device connections.

#### Scenario: Decided link is retired immediately

- **WHEN** the host approves or denies an enrollment request for a pairing room
- **THEN** the room is no longer available to a new `client-join` before the decision completes

#### Scenario: Reusing an approved link gives recovery guidance

- **WHEN** a client attempts to join a consumed or expired pairing room
- **THEN** it is rejected without replacing a live peer and receives a fresh-link recovery message

### Requirement: Desktop and server expose transport-path diagnostics

The Desktop pairing and reconnect host and the standalone signaling host SHALL record the selected WebRTC candidate-pair state, candidate types, and protocol when the pair is selected or changes. Diagnostics SHALL exclude candidate addresses and ports, pairing fragments, pairing secrets, device keys, tickets, SDP, and application data.

#### Scenario: Candidate pair is selected

- **WHEN** ICE selects or changes its candidate pair
- **THEN** both peers emit a structured diagnostic identifying local and remote candidate types, protocol, and pair state without candidate addresses, ports, credentials, or SDP

#### Scenario: Candidate-pair diagnostics are recorded

- **WHEN** pairing later fails or the peer disconnects
- **THEN** the preceding candidate-pair details are available in the local diagnostics for both sides

#### Scenario: Candidate diagnostics omit network identifiers

- **WHEN** the selected candidate pair changes
- **THEN** local diagnostics include its types, protocol, and state but omit candidate addresses and ports

### Requirement: Desktop observes transport loss after connection establishment

Desktop SHALL continue observing WebRTC peer, ICE, and required data-channel state after initial connection setup resolves. A terminal peer failure or closure, a required lane closing after the handshake, or ICE remaining `disconnected` for 15 seconds SHALL end that peer and notify the owning pairing or connection flow once, and SHALL release every request and approval wait pending on that peer without waiting for their own timeouts. A saved profile SHALL remain available for retry. When Desktop closes a peer itself it SHALL close the peer's data lanes first, so the server retires the peer and any approval it requested instead of holding them until a timeout.

#### Scenario: Peer fails after channels open

- **WHEN** a peer enters `failed` or `closed` after its channels have opened
- **THEN** the Desktop connection flow is notified once and marks that connection as unavailable

#### Scenario: Peer disconnect recovers within grace

- **WHEN** the peer and ICE report `disconnected`
- **THEN** Desktop retains the connection during the recovery grace period and reports failure if the peer does not recover before the grace expires

#### Scenario: ICE blip while peer remains connected

- **WHEN** ICE reports `disconnected` while the peer remains `connected` and ICE reconnects within 15 seconds
- **THEN** Desktop retains the connection, reports the path as degraded and then recovered, and reports no failure

#### Scenario: ICE stays disconnected

- **WHEN** ICE reports `disconnected` and has not reconnected after 15 seconds, whatever the peer state reports
- **THEN** Desktop ends the peer and notifies the owning flow once

#### Scenario: Server goes away while Desktop awaits approval

- **WHEN** the pairing peer is lost while Desktop is waiting for the host to approve its match code
- **THEN** the pairing attempt rejects with a connection-loss error instead of waiting for the approval to expire, and no device identity or profile is saved

#### Scenario: Desktop closes a peer with an approval pending

- **WHEN** Desktop closes its pairing peer while the host still shows its request as pending
- **THEN** the server retires the peer and withdraws the pending request, so it can no longer be approved

#### Scenario: Bootstrap lanes close after transfer

- **WHEN** the `api` or `asset` bootstrap lane closes after it has opened and completed its transfer
- **THEN** Desktop keeps the connection alive because those lanes are not required for the established session

### Requirement: Configured hosted endpoints

Hosted access SHALL use an **App server** (manager origin, default `https://app.terminay.com`) and a **Session server** (origin template with `<session>` once in its leftmost label, default `https://<session>.terminay.com`). A session origin SHALL be the template filled with the session id, and an id SHALL be recovered only by matching the template. No component SHALL derive one endpoint from the other or assume `app.` or `terminay.com`.

#### Scenario: Production defaults

- **WHEN** a server uses the default endpoints
- **THEN** its hosted pairing link is on `https://app.terminay.com` and its stable session origin is `https://<session-id>.terminay.com`

#### Scenario: Preview endpoints

- **WHEN** the App server is `https://app-pr123.dev.terminay.com` and the Session server is `https://<session>-pr123.dev.terminay.com`
- **THEN** the hosted pairing link is on `https://app-pr123.dev.terminay.com`
- **AND** the stable session origin is `https://<session-id>-pr123.dev.terminay.com`
- **AND** a client parsing that link with the same endpoints recovers the same session id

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

### Requirement: Desktop presents the hosted endpoints

Desktop **Settings › Remote access** SHALL present **App server** and **Session server** as two fields that default to the production values and SHALL show the validation message when a value is rejected. The embedded server SHALL use the saved pair for every hosted pairing link and session origin it advertises.

#### Scenario: Developer points Desktop at a preview

- **WHEN** a developer sets App server `https://app-pr123.dev.terminay.com` and Session server `https://<session>-pr123.dev.terminay.com` and creates a pairing link
- **THEN** the link opens the preview manager, which frames the session at `https://<session-id>-pr123.dev.terminay.com`

#### Scenario: Invalid value in Settings

- **WHEN** a developer enters a Session server without `<session>` in its leftmost label
- **THEN** the field shows the validation message and the previous valid pair stays in effect

### Requirement: Device trust carries across a replaced exposure

When the exposing host replaces its exposure — rotating it, exposing again at another session origin, or resetting identity — the replacement SHALL start with the device records of the exposure it replaces as they stand at the moment of replacement. A revoked device SHALL stay revoked and a paired device SHALL stay paired, including changes made while the replacement was being prepared. The host SHALL save that same device list on its next device write.

#### Scenario: Revocation survives rotation

- **WHEN** a device is revoked and the exposing host then rotates its exposure
- **THEN** the device is still revoked and cannot sign in
- **AND** every other paired device is still paired

#### Scenario: Paired devices survive a new session origin

- **WHEN** a device is revoked, another is paired, and the host is exposed again at another session origin
- **THEN** the revoked device is still revoked and the paired device is still paired

#### Scenario: A change made during rotation is kept

- **WHEN** a device is revoked or paired on the current exposure while a rotation is still connecting its replacement
- **THEN** that revocation or pairing is in effect on the replacement

#### Scenario: The next save keeps the carried trust

- **WHEN** the host saves its device list after replacing its exposure
- **THEN** the saved list shows revoked devices revoked and paired devices paired

### Requirement: Only the server's own host registers on the direct signaling endpoint

The server's own host SHALL reach its direct signaling endpoint over the loopback interface. The direct endpoint SHALL accept `host-ready` and `device-host-ready` only from a peer whose kernel-reported connection address is loopback, never from an address taken from a request header. Any other peer that sends either frame SHALL be disconnected without changing which host is registered, and MAY still join as a client.

#### Scenario: A LAN peer cannot take the host slot

- **WHEN** a peer connecting from a non-loopback address sends `host-ready` or `device-host-ready` to the direct endpoint, including while the server's host is reopening its socket for a pairing refresh
- **THEN** the endpoint closes that connection with code 1008 and reason `host-registration-needs-loopback` without acknowledging it
- **AND** neither host slot changes, and the server's own host still registers over loopback

#### Scenario: Every loopback form is the server's own host

- **WHEN** a peer address is in `127.0.0.0/8`, is `::1`, or is an IPv4-mapped `127.0.0.0/8` address
- **THEN** the endpoint treats it as loopback, and treats any other address as not loopback

#### Scenario: An unreadable peer address is not loopback

- **WHEN** the endpoint cannot read the peer address of a connection that sends `host-ready` or `device-host-ready`
- **THEN** it refuses that registration exactly as for a non-loopback peer

#### Scenario: A LAN peer remains a client

- **WHEN** a peer connecting from a non-loopback address sends `client-join` or `device-join` for the registered room
- **THEN** the endpoint admits it as a client under the usual handshake caps

### Requirement: Bounded pairing admission attempts

Every admission check on an active pairing room SHALL bound repeated wrong secrets. Both the non-consuming availability check and the consuming admission SHALL count a wrong secret as a failed attempt, and a room SHALL move to a `locked` state once its failed attempts reach the configured bound. A locked room SHALL be unavailable to every admission check and SHALL NOT return to an active state; it is replaced only by the room lifecycle's existing rotation or expiry. A correct secret SHALL NOT be counted as a failed attempt and SHALL leave the room active until the consuming admission spends it. A secret that is not a string or exceeds the length bound SHALL be refused without counting a failed attempt, because it can never be the one-time secret.

#### Scenario: Wrong secrets through the availability check lock the room

- **WHEN** a client presents wrong secrets to a pairing room's availability check repeatedly
- **THEN** each attempt is counted as a failed attempt and the room locks once the bound is reached
- **AND** further availability checks and consuming admissions report the room as unavailable

#### Scenario: A correct secret is not a failed attempt

- **WHEN** the availability check receives the room's correct secret
- **THEN** the room stays active and no failed attempt is recorded
- **AND** a later consuming admission with that secret still succeeds

#### Scenario: A locked room refuses both admission checks and is not revived

- **WHEN** a room is locked after bounded wrong secrets
- **THEN** the availability check and the consuming admission both reject it as unavailable
- **AND** the room never returns to an active state

#### Scenario: A malformed secret is refused without counting

- **WHEN** an admission check receives a secret that is not a string or is longer than the length bound
- **THEN** the attempt is refused as an invalid secret
- **AND** the room's failed attempts and state are unchanged

#### Scenario: A room locked while an approval is pending resolves it and registers no device

- **WHEN** a pairing room locks while an enrollment approval is pending
- **THEN** the pending request is resolved as expired and no device is enrolled
- **AND** the room stays unavailable

### Requirement: Host notifications survive an exposure replacement that cannot start

While the host is exposed, replacing its exposure (a rotate or an identity reset) SHALL keep the approval notifications and status updates of the exposure it is serving until the replacement is ready to serve. If the replacement cannot start, the host SHALL discard it and the serving exposure SHALL keep showing pending approvals and status changes. The host SHALL NOT depend on a replacement that did not start to show those notifications.

#### Scenario: A failed rotate still shows a pending approval

- **WHEN** the host is exposed, a rotate's replacement cannot start, and a device then presents an enrollment on the serving exposure
- **THEN** the rotate reports its failure and the serving exposure is still exposed
- **AND** the host shows the pending-approval notification for the requesting device

#### Scenario: Resolving that approval still updates the host

- **WHEN** a failed rotate has left the serving exposure in place and the administrator resolves the pending approval
- **THEN** the host re-reads its status for that outcome

#### Scenario: A replacement that starts takes over the notifications

- **WHEN** the host replaces its exposure and the replacement starts
- **THEN** the replacement shows the pending-approval notifications from then on
- **AND** the replaced exposure is no longer serving

### Requirement: Pending device challenges are bounded per device

The server SHALL bound the pending device challenges it holds for one device and
SHALL refuse to mint another challenge for a device that has reached its own
bound. The bound SHALL be per device, so a device at its bound does not prevent
the server from minting a challenge for any other device.

#### Scenario: A device at its bound is refused

- **WHEN** a device that has reached its pending-challenge bound requests another challenge
- **THEN** the server refuses it and names the challenge limit

#### Scenario: A device at its bound does not lock out another device

- **WHEN** one device has reached its pending-challenge bound and another device requests a challenge
- **THEN** the server mints the challenge for the other device

#### Scenario: An expired challenge stops counting toward the bound

- **WHEN** a device's pending challenge has passed its expiry and the device requests another
- **THEN** the expired challenge no longer counts toward the bound and the server mints the challenge

### Requirement: A device challenge is single-use

The server SHALL spend a challenge on the first verify attempt against it,
whether that attempt succeeds or fails, so a failed attempt cannot leave the
challenge pending until it expires. An attempt that names a different device or
session origin SHALL NOT spend the challenge.

#### Scenario: A failed verify spends the challenge

- **WHEN** a device presents a challenge with a signature that does not verify
- **THEN** the server rejects the attempt and the challenge is no longer pending

#### Scenario: A verify that does not match the challenge does not spend it

- **WHEN** a verify attempt names a device or session origin other than the one the challenge belongs to
- **THEN** the server rejects the attempt and the challenge is still pending for its own device and origin

### Requirement: The startup pairing token is retired with its room

A standalone server's local listener SHALL accept the pairing token of the room it minted at startup only while that room is active in the server's pairing store. Otherwise, or when that state cannot be read, the listener SHALL refuse the token as unauthorized, as an HTTP bearer and as a protocol-stream credential, even before the token's own expiry. Device credentials issued through that room SHALL be unaffected.

#### Scenario: A consumed pairing token is refused

- **WHEN** a device enrols with the startup pairing token, and a loopback peer then presents that token as an HTTP bearer or as the protocol-stream credential before its expiry
- **THEN** the listener refuses it as unauthorized, and the enrolled device's ticket still opens the protocol stream

#### Scenario: A rotated pairing token is refused

- **WHEN** the operator mints a replacement pairing link, and a loopback peer then presents the startup pairing token as an HTTP bearer or as the protocol-stream credential
- **THEN** the listener refuses it as unauthorized

#### Scenario: A live pairing token is accepted

- **WHEN** a loopback peer presents the startup pairing token while its room is still active and unexpired
- **THEN** the listener accepts it as the admin credential

#### Scenario: A room that is not active fails closed

- **WHEN** the startup room is locked, expired or no longer held by the pairing store, or its state cannot be read
- **THEN** the listener refuses the startup pairing token as unauthorized

### Requirement: Desktop exposure operations run one at a time

Desktop SHALL run exposure operations one at a time, in the order requested, and a failed one SHALL NOT stop later ones. Stop, shutdown and an identity reset's revocations SHALL take effect when requested, without waiting. A toggle SHALL expose or stop according to the state when it is requested, counting a pending toggle as done. A stop or shutdown SHALL close every signaling host Desktop started, and after shutdown is requested none SHALL start.

#### Scenario: Stop requested while exposure is starting

- **WHEN** the administrator stops exposure before its signaling host has registered
- **THEN** that host is closed once it has registered and the server is not exposed

#### Scenario: Exposing again after that stop

- **WHEN** exposure is started, stopped and started again while the first signaling host is still registering
- **THEN** only the last host stays open
- **AND** shutting down closes it

#### Scenario: A first start that fails late

- **WHEN** exposure is started, stopped and started again, and the first registration fails
- **THEN** the later exposure is running with no error

#### Scenario: Stopping a start that fails

- **WHEN** the administrator stops exposure while it is starting and that start fails
- **THEN** the server is not exposed, no further signaling host is started and no error is shown

#### Scenario: Other operations while exposure is starting

- **WHEN** a pairing link, rotate or identity reset is requested before the signaling host has registered
- **THEN** it runs after the registration, and every replaced host is closed

#### Scenario: A failed operation

- **WHEN** a rotate fails
- **THEN** the operations requested after it still run

#### Scenario: Stop while an earlier operation is stalled

- **WHEN** exposure is stopped or shut down while a pairing link request is waiting on signaling
- **THEN** the signaling host is closed without waiting for that request

#### Scenario: Identity reset while an earlier operation is running

- **WHEN** identity is reset while another operation is still running
- **THEN** every paired device is revoked when the reset is requested

#### Scenario: Shutdown while exposure is starting

- **WHEN** Desktop shuts exposure down before the signaling host has registered
- **THEN** shutdown completes only after that host is closed
- **AND** a start requested afterwards registers no host

### Requirement: Hosted signaling recovers without a restart

While exposure is on, a server SHALL restore a lost or unusable pairing-room or reconnect-host registration by itself. Each attempt SHALL have a bounded duration, each scope SHALL have at most one attempt in progress and one retry pending with a bounded growing delay, and a registration that succeeds SHALL NOT be torn down by an earlier attempt.

#### Scenario: An attempt that is never answered

- **WHEN** signaling accepts a registration connection and never answers it
- **THEN** the server abandons the attempt and tries again

#### Scenario: A signaling path dies without a close

- **WHEN** a signaling endpoint that has been pinging the server goes silent for longer than twice its ping interval, counting only time the server was running
- **THEN** the server drops the socket and registers again

#### Scenario: Several refreshes fail during one outage

- **WHEN** more than one refresh of the same scope fails and signaling then recovers
- **THEN** the scope registers once and stays registered

#### Scenario: Live peers during a signaling outage

- **WHEN** signaling is lost while peers are connected
- **THEN** those peers stay connected while the server restores the registration

#### Scenario: Server identity reset during an outage
- **WHEN** an exposed server's identity is reset while signaling cannot be reached
- **THEN** exposure stays on and the server keeps registering under its new identity

#### Scenario: Exposure stopped during an outage

- **WHEN** exposure is stopped while a retry is pending
- **THEN** no further registration is attempted

#### Scenario: A failed attempt is diagnosable

- **WHEN** a registration attempt fails
- **THEN** the server records one of a closed set of failure classes, with no error text, address, or credential
