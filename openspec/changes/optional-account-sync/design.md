## Context

Pairing today needs a one-time link and a match code approved on the exposing host (ADR-0013). Device keys are generated on the device and, on the web, are non-extractable, so they cannot be copied between devices. ADR-0011 treats hosted services as untrusted, and two main specs forbid a cloud account.

The identity provider is DarkAuth. It authenticates with OPAQUE and delivers each client application a **client app key** (CAK), derived in the browser from the user's account root key and encrypted to an ephemeral public key the client supplies. The provider's server never holds the CAK. The key depends on the client id and on the account key generation.

Three throwaway tests ran against real code before this design:

| Question | Result |
| --- | --- |
| Can a web page recover the same key after a reload without a prompt? | Yes, with `prompt=none` and a fresh ephemeral key. |
| Can a native app receive the same key through the system browser? | Yes, through a loopback address or a custom scheme. A program that intercepts the return without the verifier and ephemeral key gets nothing. A program that *starts* its own silent request gets the key once consent is remembered. |
| Can a server enrol a device from a signed invite over the existing relay? | Yes, over real WebRTC with the shipped transcript check. Reused, expired, revoked, altered and wrong-server attempts were refused. The relay needed no change. |

## Goals / Non-Goals

**Goals:** signing in is enough to reach chosen servers from a new device; no hosted service, including the one that stores the records, can decrypt a record or enrol a device; guests see no difference.

**Non-Goals:** syncing device private keys, settings or workspace data; syncing directly exposed servers; choosing servers to sync from the web; a sign-in for headless servers; offering identity providers other than the configured one.

## Trust model

Stated once so review can test against it.

| Attacker | What they can do | What stops the rest |
| --- | --- | --- |
| Reads or controls record storage | see how many records exist, their size class and change times; delete or replay old ones | AES-256-GCM under a CAK-derived key, record identity in the associated data, single-use invites |
| Controls the relay | deny service | the offer transcript must verify against the host key pinned in the invite before the invite is proved for enrolment |
| Takes over the user's email and resets the password | sign in as the user, with a **new** account key | old records do not decrypt; no device encrypts under a changed key until its user confirms |
| Steals one decrypted invite | enrol one device, once, before expiry | every client is told, with Revoke; use of the invite consumes it |
| Holds a revoked device that is still signed in | read records its account can fetch | revoking any device ends the server's sync chain, so no live invite exists to fetch |
| A program on the user's computer | catch the sign-in's return | PKCE and the ephemeral key; the provider asks for a click for native redirects |
| Ships malicious code from the sign-in or manager origin | obtain the key | accepted and out of scope, as for any web client of an end-to-end encrypted service |

## Decisions

**1. Sync invites, not device keys.** Each device keeps its own identity, so revocation, audit and the non-extractable web key are unchanged. *Alternative:* sync device keys. Rejected: a shared identity cannot be revoked per device and needs extractable keys. Crosses the *Server ↔ remote device* boundary.

**2. An invite is an Ed25519 key pair with an id.** The server keeps the id, public key, expiry and chain, and returns the private key once. A leaked server state file therefore admits nobody. The record holds the server id, session origin, host public key, display name, invite id and key, chain id and expiry. *Alternative:* a shared secret, rejected because the server would store something that admits a device.

**3. The invited join reuses the device session.** The invite id takes the place of the device id in `device-join`, with an invite signature over a distinct label, the session id and the client nonce. The host proves itself first with the existing transcript, scoped to the invite id. Then, on the authenticated `api` lane, the device signs a second label binding the invite id, client nonce, host public key and the digest of its new public key. Binding the device key stops a party holding only a captured signature from substituting its own. The host takes the invite id and nonce from its own peer record, never from the request, and one queue serializes check, consume, enrol and mint. *Alternative:* put the invite in a pairing room. Rejected: rooms are live, short and need a match code.

**4. Invites are single-use, and enrolment returns the successor.** Consuming an invite mints the next one in the same chain and returns it on the same lane; the joining device encrypts and stores it. A Desktop with sync on for that server also replaces a used, expired or ageing invite when it connects, while the record still exists. A deleted record means sync was turned off, and is never written again. An invite lives 30 days and is refreshed once fewer than 20 remain. If a device fails between consuming and storing, the next Desktop connection repairs the record; until then a new device falls back to a pairing link. A refused invite is answered with a host-signed refusal inside the existing `device-offer` frame, as a revoked device already is, so the client can tell it from an offline server. It is sent only when the join proof verified against an invite the server remembers, so it is not a signing oracle. *Alternative:* a reusable invite, rejected because one theft would work until expiry and leave no conflict to notice. Desktop names the invite the record already holds when it asks, and the server answers without a new one while that one is still good, so connecting often does not use up the chain's outstanding invites.

**5. Invites belong to a chain, and revocation ends chains.** The chain store is a file of its own, written before the device file, so a crash between them leaves invites dead rather than live. It is owned above any one exposure, because rotation replaces exposures. Turning sync on starts a chain; refreshing requires a live one. Revoking any device, or resetting identity, deletes every chain on that server, and only a user turning sync on again starts another. Automatic refresh can therefore never undo a revocation.

**6. Minting happens on the device lane, not in the application protocol.** Each `/api/invites/*` request spends a fresh connection ticket issued on that peer. Desktop opens a short device peer for it, because the workspace connection's `api` lane may already be closed; no live window is displaced. Desktop main owns that peer, so the invite key never reaches a renderer and Desktop stays protocol-blind (ADR-0008). For its own embedded server Desktop main calls the exposure authority directly.

**7. Records.** From the CAK, HKDF-SHA256 with separate labels gives a record key, an id key and a check value. The record id is an HMAC of the server id, so writes replace and storage learns no name. Plaintext is a two-byte length, bounded JSON and zero bytes, 2 KiB in all, with a random 12-byte nonce. The session origin is matched against the one configured template, never the looser matcher that also admits loopback and production. Associated data is the format version, subject and record id. The check value stays on the device and detects a changed key.

**8. Key custody.** Desktop keeps the CAK, refresh token and check value in one record encrypted by the operating system, and refuses to sign in where that is unavailable. The manager keeps the CAK in memory only and recovers it with a top-level `prompt=none` round trip when the user opens a synced server or asks to show new ones, never by itself. A hidden frame is not possible: the provider forbids framing and browsers partition its cookies. It keeps the refresh token, check value and the labels and origins of synced servers in manager-origin IndexedDB; a refresh token alone fetches ciphertext. The CAK never enters a session frame. *Alternative:* a non-extractable CAK in IndexedDB; rejected for now because it outlives the sign-in. Desktop's own dialog, not a window, asks before it accepts a changed key or deletes every record, because a window runs a bundle a server supplied. For the same reason only windows on Desktop's own verified Local bundle get the `account` capability, its changes, synced entries and the account setting; the main process refuses everyone else, so a compromised server cannot name the user, change what syncs, or pair this computer with another server. *Alternative:* every window with a gesture, rejected because the server's own page produces the gestures. A stored record that cannot be decrypted, as with a locked keyring, is unavailable rather than empty: it is never overwritten, and it is read again when asked. After a changed key is accepted, a server's earlier record stays until the server is reached and the new one is stored, so sync turned off elsewhere is told apart from a server not yet rewritten.

**9. Web enrolment runs in the server's own session frame.** That page also runs the server's own code, so it is trusted with that server's invite and nothing else: it returns only a successor id, key and expiry, and the manager keeps every other field. WebRTC runs only there. The manager decrypts the record and sends the invite to the frame of that exact origin when the frame asks for a credential and none is vaulted. The frame returns the successor on the same bus. The manager resolves both by `event.origin`, so one server can never receive or replace another's invite.

**10. Lazy enrolment.** A synced server is a list entry until opened. No background connection is made, an unreachable server costs nothing, and an invite is used only when the user wants that server on that device.

**11. Sign-in through the system browser, returning to a loopback address.** Desktop listens on `127.0.0.1` at a free port for one return and serves a page that hands its own URL back. Linux Desktop ships only as an AppImage, which does not dependably register a URL scheme, and a loopback listener is testable everywhere. This needs two general provider features: loopback redirects that ignore the port (RFC 8252 section 7.3), and explicit consent for native redirects (section 8.6). Desktop and web share one client id because the CAK depends on it. The return page is served with no caching, no referrer and a policy that allows only its own script, carries a one-time value, and replaces its address before posting it back.

**12. Desktop pins the production provider.** With production hosted endpoints, issuer and client id are constants in Desktop, so the manager origin cannot redirect Desktop's sign-in. With administrator-configured endpoints (ADR-0136) they come from that App Server, which is how a self-hosted provider works without new settings.

**13. Storage API.** `GET`, `PUT` and `DELETE /api/account/records`, and `DELETE /api/account`. Bearer access tokens are verified against the issuer's keys, audience, `token_use` and expiry. Writes carry the revision they replace. Only asymmetric signature algorithms are accepted, and tokens only in the authorization header. The API answers on the manager host only, marks answers uncacheable and sets no cross-origin header. Its server-side contract is specified in `terminay.com`; this repository specifies what clients rely on. It is absent without configuration.

**14. Two switches, both off.** The API is absent until configured. When configured, the manager shows its entry only if the deployment also announces it; until then `#account` opens it, so an operator can try it first. On Desktop a device setting reveals the controls.

**15. No polling.** Records are fetched at sign-in, at app start, when the server list opens and after a refused invite (ADR-0028).

**16. A Sync page on this device.** The switch, the account and a switch for each server sit in **Settings › Sync** under this device, on Desktop only. **Remote access** is one server's page, and the account belongs to the device; **Servers** stays one empty state until a server is saved. The joined-device notice is about one server, so it is on that server's Remote access page and, to be seen outside Settings, in the connection menu with a mark on its button.

## Boundaries crossed

| Decision | Boundary |
| --- | --- |
| 1, 2, 3, 4, 5 | Server ↔ remote device |
| 3, 4 | Server ↔ hosted signaling |
| 6 | Desktop main ↔ renderer, and Server ↔ remote device |
| 7, 13, 15 | client host ↔ account record store (new) |
| 8, 11, 12, 14 | client host ↔ identity provider (new) |
| 9, 10 | manager ↔ session frame |

## Risks / Trade-offs

- [A revoked device that keeps its CAK and account session can read *future* records] → chains end on revocation, and the notice tells the user to sign that device out of the account too, before turning sync on again.
- [Sync is only as strong as the account] → key-change confirmation, single-use invites, notices, and per-server choice.
- [Two devices use one invite at once] → the loser learns it was refused, waits briefly for the successor and retries once.
- [Sync is turned off while a server is away] → the user is told, the record is deleted, and Desktop ends the chain when it next connects.
- [An installed iPhone app may open the provider in a sheet] → sign-in is only ever user-started, and this is checked on a real device before the feature is announced.
- [A password reset must end existing sign-ins] → the provider already deletes every session on reset; a test there keeps it so.
- [Shared pairing code gains a second path to enrolment] → separate endpoint, separate proof labels, existing pairing tests unchanged.
- [The refresh token sits in browser storage] → it cannot decrypt, the manager's content policy admits only its own scripts, and tokens rotate on use.

## Migration Plan

Merge DarkAuth, then Terminay, then `terminay.com`. Nothing is visible until the deployment sets the issuer and client id. Rollback is removing that configuration: paired devices keep working because they hold ordinary device identities.

## Open Questions

None. ADR-0013's second decision, that only a match code authorizes first pairing, is narrowed by the new ADR.
