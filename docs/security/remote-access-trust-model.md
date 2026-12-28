# Remote-access trust model

An engineering overview of who and what is trusted when a terminal is reached
from another device. It describes shipped behaviour of `main`; anything not
released is under [Not yet shipped](#not-yet-shipped). Claims cite the code that
holds them. **Unknown** means the repository does not establish it.

The user-facing account of the same model is on terminay.com (Security, and
Privacy and data). Terms here match those pages: *server*, *device*,
*pairing link*, *match code*, *invitation*, *account*, *revoke*, *forget*,
*reset server identity*.

Hosted code (the web app, session pages, signaling relay and account record
store) lives in a separate, private repository. Statements about it were read
from that source and say *hosted source*; what is deployed can differ.

## In short

- Terminals run on your server. Traffic between a device and that server is
  encrypted end to end (DTLS over WebRTC).
- **Pairing is the trust point.** A paired device has administrative access to
  that server, including its remote-access controls
  ([ADR-0146](../../openspec/adr/0146-the-server-desktop-is-a-server-wide-trust-domain-with-one-controlling-client.md)).
- **Encryption protects data, not code.** Whoever can change the code you run
  (an installed build, or the web app your browser downloads) can use your keys
  and read your terminals.
- An account is optional. A server you allow it on lets that account admit a
  device without a match code; every server starts in manual pairing only.

## Confidentiality and integrity are separate

| | What protects it | What does not |
| --- | --- | --- |
| Traffic between device and server | DTLS, bound to the server's signed transport transcript | — |
| Stored device keys and account keys | Operating-system protected storage (Desktop); non-extractable platform keys (browser) | Code running in that app or page can still *use* them |
| Installed Desktop and server code | Release signing and update checks, which differ per platform: [release integrity](./release-integrity.md) | Transport encryption |
| Code a browser downloads | HTTPS, the content security policy, and an hourly after-the-fact comparison of `app.terminay.com` with a signed file list (`scripts/verify-hosted-app.mjs`) | Non-extractable keys, URL fragments, or the signed list: none stops different code being served |

The comparison covers the app origin's files. It does not cover session
origins' responses, response headers, or what any one visitor was served.

## The model, area by area

Each section states what is trusted, what is encrypted, who can authorise
access, what metadata remains, and what a lost device or account means.

### Device identity

- **Trusted:** the client that holds the private key, and its code.
- **Stored:** Desktop keeps an RSA key and the server pin under Electron
  `safeStorage`, mode 0600, refusing the unprotected `basic_text` backend
  (`electron/remote/deviceCredentialStore.ts`). A browser keeps a
  non-extractable key in IndexedDB, per session origin or in the web app's
  vault (hosted source;
  [ADR-0012](../../openspec/adr/0012-pwa-framed-session-host.md)).
- **Authorises:** the server admits a key by host approval or by an invitation.
- **Metadata:** the server records public key, device name, timestamps and
  revocation in a mode-0600 file (`apps/terminay-server/src/standaloneStateFiles.ts`).
- **Lost device:** the key cannot be copied out of a browser, but whoever can
  unlock the device can use it. No passphrase, user-presence check or
  enrolment expiry applies. Revoke it on each server.

### Server identity and pinning

- **Trusted:** the server computer and its Ed25519 host key.
- **Stored:** Desktop protects the key with `safeStorage` and will not expose
  without it; the standalone server keeps it in a mode-0600 file that is not
  encrypted (`apps/terminay-server/src/remote/hostedHostKey.ts`).
- **Pinning:** each device saves the host public key at pairing. A different
  key is refused and needs pairing again (`electron/remote/deviceCredentialStore.ts`,
  `src/remote/services/authenticatedWebRtcTransport.ts`).
- **Reset:** *reset server identity* revokes every device, ends invitations and
  makes a new key (`electron/remote/serverOwnedExposure.ts`,
  `apps/terminay-server/src/cli.ts`).
- **Lost or copied host key:** its holder can pose as that server to devices
  that pinned it, until they pair with a reset identity.

### First pairing

- **Trusted:** the pairing link's channel, the person approving on the server,
  and the client code.
- **Secret:** the part after `#`, which browsers do not send to web servers.
  It derives the room id, pairing token and relay join token
  (`apps/terminay-server/src/remote/hostedPairingSecrets.ts`).
- **Authentication:** the offer carries a fragment-keyed MAC and a host
  signature, both checked before anything is sent
  (`packages/protocol/src/transportAuthentication.ts`).
- **Authorises:** approval of a matching five-character code
  (`packages/protocol/src/pairingApproval.ts`), on the server or by a device
  already paired with it. Approval lapses after 120 seconds and the room after
  five minutes or five wrong secrets (`packages/server-core/src/remote/pairing.ts`).
- **Metadata:** the session id, optional host name and expiry are in the URL
  query, so the web server sees them (`packages/protocol/src/hostedPairingUrl.ts`).
- **Leaked link:** not enough without an approval. Treat it as a password all
  the same.

### Reconnect

- The device signs its request to join; the client requires the pinned host
  signature; a single-use challenge and a ticket bound to the peer follow
  (`apps/terminay-server/src/remote/hostedPairingHost.ts`,
  `packages/server-core/src/remote/deviceAuthentication.ts`).
- No account takes part. A device reconnects until it is revoked.

### WebRTC

- The signed transcript binds the server, its key, the client's nonce, the
  offer, its lifetime and the DTLS fingerprints. A client refuses any change to
  the offered SDP (`src/remote/services/authenticatedWebRtcTransport.ts`).
- The client's answer is not signed; the server authenticates the client
  afterwards, by device signature, ticket, pairing secret or invitation.
- Browser verification is in the hosted source. It was not reviewed for this
  document.

### Signaling relay, STUN and TURN

- **Trusted for availability only.** It can delay or deny connections. It
  cannot read terminal traffic or pose as a server, and cannot replace a live
  host registration with another key.
- **Metadata it sees:** client IP addresses, session, room and device ids,
  nonces, device proofs, the host public key, SDP and ICE candidates (network
  addresses) and timing. In the hosted source, signaling events have a
  60-second retention and rate limits are keyed by IP. Proxy, CDN and hosting access logs and their retention
  are **unknown**.
- **STUN and TURN:** a public Google STUN server is the default and sees client
  addresses (`apps/terminay-server/src/remote/hostedPeerLifecycle.ts`). No TURN
  relay is configured by default; an administrator's TURN server would see
  addresses, volume and timing, not content.
- **Direct mode:** the server's own signaling listener uses a self-signed
  certificate that is not a trust input; the pinned host key is.

### Downloadable UI and the web app

- **Desktop** runs only the workspace packaged inside it, for every server
  (`apps/terminay-desktop/src/main/serverBundleHost.ts`). Its integrity is the
  installed application's.
- **Browser:** the web app and session pages come from Terminay's hosting; the
  workspace comes from your server over the authenticated channel
  (`apps/terminay-web/src/browserBundleHost.ts`). So a browser trusts both the
  hosting and the server. Cached copies are not encrypted by the app.
- **Trusted:** whoever can publish or serve `app.terminay.com` or a session
  origin. Manager pages enforce a content security policy and CI signs their
  file list (hosted source).

### Desktop renderer and preload boundary

- Workspace windows run with context isolation, sandbox and web security on,
  without Node, and may not open windows (`electron/serverUiHost.ts`,
  `electron/main.ts`).
- The preload exposes a closed host bridge and opaque byte ports
  (`electron/serverUiPreload.ts`). IPC checks the sender's frame, window and
  origin (`electron/trustedIpcSender.ts`).
- **What the boundary does not do:** it keeps the page away from the operating
  system, not from the server. Over its connection the page has that
  connection's full authority.

### Signing in (system browser)

- Sign-in happens in the system browser: authorization code with PKCE, a random
  state and a fresh key for delivering the account key
  (`packages/protocol/src/accountSignIn.ts`). Desktop takes the answer on a
  one-time `127.0.0.1` listener (`electron/account/accountSignInListener.ts`).
  Production Desktop uses a fixed identity provider
  (`electron/account/accountSync.ts`); the web app takes its provider from the
  hosted service.
- **Stored:** Desktop keeps the account key and refresh token in one
  `safeStorage`-encrypted file (`electron/account/accountStateStore.ts`). A
  browser keeps keys derived from the account key, non-extractable, and the
  refresh token as an ordinary value (hosted source).
  Anyone who can use that browser profile can use the synced list.
- **Trusted:** the identity provider and its sign-in page. How it creates,
  wraps and holds the account key is **unknown** from this repository.

### Account records

- **Encrypted on the device** with AES-256-GCM under keys derived from the
  account key, padded to one size: server name, address, host key, invitation
  and deletion markers (`packages/protocol/src/accountRecords.ts`).
- **Metadata the store keeps:** a hash of the account's issuer and subject,
  opaque record ids, revision and ciphertext (hosted source). It also observes the account on each request, record
  count, timing and IP address.
- **A hostile store** can withhold, replay or delete. It cannot read records
  with what it holds, or remove a connection from a device.

### Invitations

- A server makes a single-use invitation for at most 30 days and keeps only its
  public key; at most eight chains with two live invitations each, a successor
  being issued on redemption (`packages/server-core/src/remote/serverInvites.ts`,
  `packages/protocol/src/serverInvites.ts`).
- **Consent:** a server makes, renews and redeems invitations only for the one
  account its owner allowed, and is manual pairing only until then
  (`packages/server-core/src/remote/serverInvites.ts`,
  [ADR-0238](../../openspec/adr/0238-account-access-needs-the-server-owners-consent.md),
  [contract](../contracts/account-access.md)). The owner answers on the server's
  Desktop or with the standalone server's `account-access` command. Under
  [ADR-0243](../../openspec/adr/0243-paired-administrators-can-approve-first-account-access.md),
  a paired administrator can also give the first approval from Desktop.
  The server requires a fresh device ticket bound to that peer, an undecided
  policy and no revocation hold. A compromised administrator can make this
  decision directly. The host confirmation protects against accidental
  approval in Desktop. Use the server's manual-only setting to block remote
  approval. An administrator with shell access may also have local operator
  privileges. A request names the account by a proof derived from the account
  key. The server stores only its digest.
- **Who can ask:** any device already paired, or the server's own Desktop, with
  the proof of the allowed account. Asking with another one grants nothing.
- **Withdrawal:** turning account access off ends outstanding invitations at
  once, including across restarts. It revokes no device.
- **Effect:** the holder enrols a new device with its own key, **with no match
  code and no approval**. Connected clients are told and offered *Revoke* or
  *Keep*.
- **Lost account:** see [below](#lost-device-and-compromised-account).

### Revocation

- Revoking a device ends every outstanding invitation on that server, drops the
  device's challenges and tickets and closes its connections
  (`apps/terminay-server/src/remote/serverExposure.ts`). It works while the
  server is not exposed.
- It is **per server**. It does not revoke other devices, including any
  admitted by an invitation that the revoked device asked for.
- After a removal the server starts no new invitation chain until a paired
  device asks again (**Allow**).

### Lost device and compromised account

| Action | Takes access away? | Notes |
| --- | --- | --- |
| Sign out | No | Removes account keys from that device only |
| Forget a server | No | Removes the connection from your devices |
| Delete synced data | No | Invitations already copied stay usable until they expire or a revocation ends them |
| Turn account access off | No | Ends outstanding invitations on that server; no new device joins by account |
| Revoke a device | Yes, on that server | |
| Reset server identity | Yes, every device on that server | |

- **Lost paired device:** revoke it on every server it could reach, and end its
  session with the identity provider. A server you cannot reach cannot be
  revoked, and nothing wipes the device. Review the device list for devices you
  do not recognise.
- **Lost signed-in device:** it still holds the account key. After **Allow**,
  new invitations are written to records it can read on servers that allow the
  account, so secure the account first.
- **Compromised account, including its key:** the holder can enrol on every
  server that allows it. There is no account-wide switch: secure the account,
  turn account access off on each server, then revoke on each server, using *reset server identity* if in doubt.
- **Changed account key:** nothing is read or written under it until the user
  confirms. Invitations made under the old key stay live until used, expired or
  ended.

### Push notifications

Push enrolment belongs to a device, not the account, and is removed when the
device is revoked (`apps/terminay-server/src/cli.ts`, `electron/main.ts`).

## ADR reconciliation

Accepted ADRs are not edited. This is how shipped behaviour compares.

| Record | Shipped | Differences |
| --- | --- | --- |
| [ADR-0011](../../openspec/adr/0011-security-trust-boundary-model.md) trust boundaries | Holds for signaling, transcript binding and pinning | Its text speaks of PIN approval; approval is a match code ([ADR-0013](../../openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md)), or an invitation. The downloaded workspace relies on the authenticated channel and server for its integrity; a browser does not itself recompute the bundle hash |
| [ADR-0230](../../openspec/adr/0230-an-optional-account-syncs-invites-a-server-mints-never-device-keys.md) account syncs invitations | Decisions 1–4 and 6 shipped; 5 as restated by ADR-0231 | The fixed-identity-provider rule covers Desktop; the web app is told its provider by the hosted service |
| [ADR-0231](../../openspec/adr/0231-signing-in-syncs-every-connection.md) signing in syncs every connection | Shipped, superseded in part by ADR-0238 | **Allow** is a request from a paired device, which the server trusts as it trusts that device. An invite request cannot grant account access |
| [ADR-0238](../../openspec/adr/0238-account-access-needs-the-server-owners-consent.md) account access needs consent | Shipped, superseded in part by ADR-0243 | |
| [ADR-0243](../../openspec/adr/0243-paired-administrators-can-approve-first-account-access.md) first account approval | Implemented | Paired administrators can confirm an undecided server. |

## Not yet shipped

This is not part of any release described above.

- **Lost-device checklist** (issue #1633, pull request #1641, unmerged). A
  guided per-server revocation flow with clearer sign-out, forget and delete
  wording. It adds no new authority.
