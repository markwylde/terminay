## ADDED Requirements

### Requirement: Signing in is optional

Terminay SHALL be fully usable without an account. No surface SHALL open a sign-in prompt by itself, block or delay a feature on signing in, or repeat an invitation the user passed over. On Desktop the account controls SHALL appear only after the user turns on the device setting **Sync servers between devices**, which is off by default. At the manager, sign-in SHALL be one quiet entry, shown only where the deployment configures and announces it. A device that is not signed in SHALL send no request to the identity provider or to the account records API.

#### Scenario: Guest pairs as usual

- **WHEN** a user who is not signed in opens a pairing link
- **THEN** pairing, approval, and connection run without any mention of an account and without a request to the identity provider

#### Scenario: Desktop setting is off

- **WHEN** Desktop starts with **Sync servers between devices** off
- **THEN** no account control is shown and no account request is made

#### Scenario: Deployment does not configure an account provider

- **WHEN** the hosted deployment has no account provider configured
- **THEN** the manager shows no sign-in entry and the account API answers as not found

### Requirement: Account key custody

The client app key delivered at sign-in SHALL be verified against the delivery hash, client, subject, state, and return address of that sign-in before use. Desktop SHALL store it, with the refresh token, only in a record encrypted by the operating system, and SHALL refuse to sign in where that encryption is unavailable. The manager SHALL hold it in memory only. It SHALL never reach a renderer, a session iframe, a server, a log, or a hosted service. Signing out SHALL erase the key and tokens from the device and ask the provider to revoke the refresh token.

#### Scenario: Reload loses the key and recovers it silently

- **WHEN** a signed-in user reloads the manager and a record needs decrypting
- **THEN** the manager obtains the key again through a sign-in round trip that shows no prompt while the provider session is live

#### Scenario: No protected storage on Desktop

- **WHEN** operating-system encryption is unavailable
- **THEN** Desktop explains that it cannot sign in on this computer and stores nothing

#### Scenario: Signing out

- **WHEN** the user signs out
- **THEN** the key, tokens, and never-opened synced servers are gone from the device, and servers it already paired with keep working

### Requirement: Desktop sign-in uses the system browser

Desktop SHALL sign in through the system browser with an authorization-code request carrying PKCE, a random state, and a fresh ephemeral public key. It SHALL receive the result once on a listener bound to the loopback address that accepts only the expected state and closes after one result, cancellation, or five minutes. With the production hosted endpoints, Desktop SHALL use a built-in provider address and client id and SHALL NOT take them from a hosted service.

#### Scenario: Intercepted return is useless

- **WHEN** another program obtains the return address contents
- **THEN** it can neither redeem the code nor decrypt the delivered key, because the verifier and ephemeral private key never left Desktop

#### Scenario: Unexpected return is refused

- **WHEN** a request reaches the listener with a different state or a foreign host header
- **THEN** it is refused and the pending sign-in is unaffected

#### Scenario: Hosted service names another provider

- **WHEN** production endpoints are in use and the manager origin reports a different provider
- **THEN** Desktop still signs in with its built-in provider

### Requirement: Server invites

A server SHALL mint an invite only for a peer that has consumed a connection ticket, or for its own Desktop host. An invite SHALL be an Ed25519 key pair with a random id, SHALL expire after 30 days, and SHALL enrol at most one device. The server SHALL store the id, public key, chain, and expiry durably, and SHALL return the private key exactly once and never store it. Invites SHALL belong to a chain; starting a chain SHALL require an explicit request, and refreshing one SHALL require that chain to be live. A server SHALL bound its live chains and the live invites in each.

#### Scenario: Unauthenticated peer asks for an invite

- **WHEN** a peer that has not consumed a ticket requests an invite
- **THEN** the server refuses and mints nothing

#### Scenario: Refresh after the chain ended

- **WHEN** a client asks to refresh a chain that was ended
- **THEN** the server refuses, and sync for that server stays off

### Requirement: Enrolment by invite

A device SHALL join with an invite through the server's device signaling session, naming the invite id and proving the invite key over a dedicated label, the session id, and its fresh nonce. The device SHALL verify the host's transport transcript against the host key in the invite before sending anything else. Enrolment SHALL be requested on the authenticated `api` lane with a proof, under a second label, that binds the invite id, client nonce, host public key, and the digest of the new device public key. The server SHALL then enrol the device without a match code, consume the invite durably before answering, and return the device id, a ticket bound to that peer, and a successor invite in the same chain. An unknown, expired, consumed, or ended invite, or a proof that does not verify, SHALL enrol nothing. A peer joined by invite SHALL reach no other device endpoint before it is enrolled.

#### Scenario: Live invite enrols one device

- **WHEN** a device presents a live invite with valid proofs
- **THEN** it is enrolled with its own key, connects without a match code, and receives a successor invite

#### Scenario: Reused invite

- **WHEN** a second device presents an invite that was already used
- **THEN** no offer is made and nothing is enrolled

#### Scenario: Expired or ended invite

- **WHEN** a device presents an expired invite or one whose chain was ended
- **THEN** no offer is made and nothing is enrolled

#### Scenario: Substituted device key

- **WHEN** an enrolment proof made for one device key is sent with another
- **THEN** the server refuses and the invite remains unused

#### Scenario: Wrong server

- **WHEN** the host that answers does not hold the host key named in the invite
- **THEN** the device stops before sending its key, name, or enrolment proof

### Requirement: Synced records are encrypted on the device

Each record SHALL be encrypted with AES-256-GCM under a key derived from the client app key, with the format version, account subject, and record id as associated data and a fresh random nonce, after padding the plaintext to a fixed size. The record id SHALL be a keyed digest of the server id. A client SHALL accept a record only when it decrypts, matches its closed shape, its id matches its server id, and its session origin belongs to the configured hosted endpoints. A record that fails SHALL be ignored without affecting others.

#### Scenario: Altered record

- **WHEN** the store returns a record with a changed byte, or under another record's id
- **THEN** the client ignores it and still lists the others

#### Scenario: Record names a foreign origin

- **WHEN** a decrypted record names a session origin outside the configured hosted endpoints
- **THEN** the client ignores it

### Requirement: A changed account key needs confirmation

A device SHALL keep a check value derived from the account key. When a sign-in for the same account delivers a key that does not match, the device SHALL say the account's key changed, explain that a password reset does this, and neither read nor write a record until the user confirms. Declining SHALL sign the device out.

#### Scenario: Password was reset by someone else

- **WHEN** a sign-in delivers a different key from the one this device knows
- **THEN** no invite is encrypted under the new key unless the user confirms

#### Scenario: User confirms the change

- **WHEN** the user confirms
- **THEN** the device adopts the new key, and servers synced from this device are written again under it

### Requirement: Syncing is chosen per server

Desktop SHALL let a signed-in user turn sync on or off for each server that is reachable through the configured hosted endpoints, and SHALL sync none until asked. Turning it off SHALL end that server's chain when the server is reachable and delete the record. A server that cannot be synced SHALL say why. While a synced server is connected, Desktop SHALL replace its invite when the stored one is missing, used, or has fewer than 20 days left, and SHALL report sync as off when the server says the chain ended.

#### Scenario: Nothing syncs at sign-in

- **WHEN** a user signs in on Desktop with three saved servers
- **THEN** all three show sync off and no record is written

#### Scenario: Turning sync off

- **WHEN** the user turns sync off for a connected server
- **THEN** its record is deleted and its outstanding invites no longer enrol a device

#### Scenario: Ageing invite

- **WHEN** Desktop connects to a synced server whose invite has fewer than 20 days left
- **THEN** it stores a fresh invite in the same chain

### Requirement: Synced servers appear on a signed-in device

A signed-in device SHALL list synced servers it has not paired with beside its saved servers, marked as synced. Listing SHALL open no connection. Opening one SHALL enrol this device with the invite, save an ordinary connection, store the successor record, and connect. When the invite is refused, the client SHALL fetch the record again and retry once if it changed, then offer a pairing link. Records SHALL be fetched at sign-in, at start, when the server list opens, and after a refused invite, and SHALL NOT be polled.

#### Scenario: Second device opens a synced server

- **WHEN** a server is synced from one device and the user opens it on another signed-in device
- **THEN** the second device connects without a link or match code, and the stored record holds a successor invite

#### Scenario: Two devices race for one invite

- **WHEN** a device's invite was used by another device moments earlier
- **THEN** it fetches the successor and enrols with it

#### Scenario: No live invite remains

- **WHEN** the invite is refused and no newer record exists
- **THEN** the client says the server needs a pairing link and keeps the entry

### Requirement: Joining through sync is announced

When a device is enrolled by invite, the server SHALL record it in the audit log and tell every connected client, naming the device. The notice SHALL offer **Revoke** and **Keep**, SHALL persist across reconnects until one is chosen on any client, and SHALL NOT appear on the device that joined. Desktop SHALL also raise a native notification for its own server.

#### Scenario: Notice reaches other clients

- **WHEN** a phone joins through sync while a laptop is connected
- **THEN** the laptop shows that the phone joined, with **Revoke** and **Keep**

#### Scenario: Revoke from the notice

- **WHEN** the user chooses **Revoke**
- **THEN** that device is revoked and its connections close

### Requirement: Revoking a device ends sync for the server

Revoking any device or resetting server identity SHALL end every invite chain on that server in the same durable change, before the revocation is reported as done. Clients SHALL show that sync is off for that server because a device was removed, and SHALL advise signing a lost device out of the account. Only a user turning sync on again SHALL start another chain.

#### Scenario: Revoked device tries to return

- **WHEN** a revoked device that is still signed in presents the invite it last stored or fetched
- **THEN** the server refuses it

#### Scenario: Automatic refresh cannot undo a revocation

- **WHEN** a Desktop with sync on reconnects after a device was revoked
- **THEN** no invite is minted and sync for that server shows as off

### Requirement: Account records API

The hosted deployment SHALL serve the account records API on the manager host only, for requests carrying an access token that verifies against the configured provider's keys, issuer, client audience, access-token use, and expiry. It SHALL scope every operation to the token's subject, bound record count, size, and request rate, refuse a write whose stated revision is not the stored one, and delete all of an account's records on request. It SHALL log no token, subject, record id, or ciphertext, and SHALL send no cross-origin permission.

#### Scenario: Token for another application

- **WHEN** a request carries a valid token issued to a different client, or an id token
- **THEN** it is refused

#### Scenario: Session origin calls the API

- **WHEN** a request reaches the API on a session host
- **THEN** it is answered as not found

#### Scenario: Stale write

- **WHEN** a client writes over a revision it has not seen
- **THEN** the write is refused with the current revision and nothing is lost
