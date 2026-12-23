# account-sync Specification

## Purpose

A user who chooses to sign in can open their servers on their other devices without a pairing link or a match code, while no hosted service can read what is synced or reach a server with it, and everyone else uses Terminay as before.

## Requirements

### Requirement: A delivered account key is verified

The client app key delivered at sign-in SHALL be used only after its delivery matches the hash from the token response and names the expected client, subject, state, and return address, has a 12-byte initialization vector, and has not expired. The id token SHALL name the provider the sign-in was started with as its issuer and SHALL not have expired. Answers from the provider SHALL be read only up to a fixed size. The ephemeral private key and the code verifier SHALL be discarded once used.

#### Scenario: Delivery for another sign-in

- **WHEN** a delivered key names a different client, subject, state, or return address, has expired, or does not match its hash
- **THEN** the sign-in fails and nothing is stored

#### Scenario: Id token from elsewhere

- **WHEN** the id token names another issuer, has expired, or lacks either claim
- **THEN** the sign-in fails and nothing is stored

### Requirement: The account key stays where it is held

Desktop SHALL store the account key, refresh token, and per-server sync state only in one record encrypted by the operating system, and SHALL refuse to sign in where that encryption is unavailable or only a plain-text fallback exists. The manager SHALL discard the account key once it has derived its keys, and SHALL keep those only as non-extractable browser keys in storage of its own origin, erased at sign-out. Neither SHALL ever reach a renderer, a session iframe, a server, a log, or a hosted service. Logs, diagnostics and audit events SHALL NOT carry an invite id, chain id, invite key, token or account subject.

#### Scenario: No protected storage on Desktop

- **WHEN** operating-system encryption is unavailable or falls back to plain text
- **THEN** Desktop explains that it cannot sign in on this computer and stores nothing

#### Scenario: Protected storage is locked

- **WHEN** a stored account record exists and the operating system cannot decrypt it now
- **THEN** Desktop shows the account as unavailable, not as signed out, leaves the record as it is, and shows the account again once it can be read

#### Scenario: Renderer asks for account state

- **WHEN** a Desktop renderer reads or changes account state
- **THEN** it receives a display name, status, and server list, and no key, token, or invite

#### Scenario: Browser keys cannot be read out

- **WHEN** the manager stores the account of a signed-in user
- **THEN** its derived keys are stored as non-extractable keys and the account key is not stored

### Requirement: Only the Local bundle may use the account

Desktop SHALL offer the account, its changes and synced servers only to a window showing the verified interface Desktop ships for its own Local server. It SHALL enforce this in its main process, whatever the window asks. In any other window the Sync page SHALL hold only a control that opens it in a Local window. When such a window asks to rename or forget a saved server that is in the account, Desktop SHALL ask the user in its own dialog before anything changes.

#### Scenario: Compromised server interface

- **WHEN** a window running a remote server's bundle asks for account state, an account action or a synced server
- **THEN** Desktop refuses it, tells it nothing of the account, and changes nothing

#### Scenario: Window switches server

- **WHEN** a window changes between Local and another server
- **THEN** no account change reaches the document of the other server

#### Scenario: Opening Sync from another server's window

- **WHEN** the user presses the control on the Sync page of a window showing a remote server
- **THEN** the Sync page opens in a window on the Local bundle, and the first window learns nothing of the account

#### Scenario: Another server's window forgets a connection

- **WHEN** a window running a remote server's bundle asks to forget a server that is in the account
- **THEN** Desktop asks in its own dialog, and changes nothing unless the user agrees

### Requirement: Signing out

Signing out SHALL erase the account key, tokens, and synced servers never opened on this device, and SHALL succeed offline, asking the provider to revoke the refresh token when it can be reached. It SHALL NOT delete records, end invites, or forget servers the device has paired with.

#### Scenario: Signing out offline

- **WHEN** the user signs out with no network
- **THEN** the account key and tokens are gone from the device, and servers it paired with keep working

#### Scenario: Other devices are unaffected

- **WHEN** a user signs out on one device
- **THEN** servers stay synced on the user's other devices

### Requirement: Desktop sign-in uses the system browser

Desktop SHALL sign in through the system browser with an authorization-code request carrying PKCE, a random state, and a fresh ephemeral public key. It SHALL receive the result on a listener bound to `127.0.0.1` at a free port, which SHALL accept one result for the expected state from its own page, SHALL refuse any other host header or origin, except that the browser's return itself MAY carry the origin `null`, and SHALL close after that result, cancellation, or five minutes. Its page SHALL be uncacheable, load nothing, and clear its address at once.

#### Scenario: Intercepted return is useless

- **WHEN** another program obtains the return address contents
- **THEN** it can neither redeem the code nor decrypt the delivered key, because the verifier and ephemeral private key never left Desktop

#### Scenario: Unexpected return is refused

- **WHEN** a request reaches the listener with a different state, host header, or origin
- **THEN** it is refused and the pending sign-in is unaffected

#### Scenario: Browser asks for an icon

- **WHEN** the browser requests another path from the listener
- **THEN** it is answered as not found and the pending sign-in is unaffected

### Requirement: Desktop chooses its identity provider safely

With the production hosted endpoints, Desktop SHALL use a built-in provider address and client id. With administrator-configured endpoints it SHALL read them from that App Server, and SHALL accept the provider and every endpoint it advertises only as credential-free HTTPS addresses, or loopback HTTP when the App Server is itself loopback.

#### Scenario: Hosted service names another provider

- **WHEN** production endpoints are in use and the manager origin reports a different provider
- **THEN** Desktop still signs in with its built-in provider

#### Scenario: Unsafe provider address

- **WHEN** a configured App Server or its provider reports an address with another scheme or with credentials
- **THEN** Desktop refuses it and opens nothing

### Requirement: Server invites

A server SHALL mint an invite only when the request spends a connection ticket issued on that same peer to a device that is not revoked, or comes from its own Desktop host. An invite SHALL be an Ed25519 key pair with a random id, SHALL expire within 30 days, and SHALL enrol at most one device. The server SHALL store the id, public key, chain, and expiry durably, and SHALL return the private key exactly once and never store it.

#### Scenario: Unauthenticated peer asks for an invite

- **WHEN** a peer requests an invite without a valid ticket
- **THEN** the server refuses and mints nothing

#### Scenario: Revoked peer asks for an invite

- **WHEN** a device is revoked and then uses a channel it still has open to request an invite
- **THEN** the server refuses and mints nothing

### Requirement: Invites belong to a chain

Every invite SHALL belong to a chain. Minting into a chain SHALL require it to be live. After every chain was ended because a device was removed, the server SHALL refuse to start another unless the request states that a person asked for it. A server SHALL bound its live chains, and SHALL keep at most two live invites in a chain, retiring the oldest. Chains and unanswered join notices SHALL carry across a replaced exposure and a restart.

#### Scenario: Refresh after the chain ended

- **WHEN** a client asks for an invite in a chain that was ended
- **THEN** the server refuses, and sync for that server stays off

#### Scenario: Exposure is replaced

- **WHEN** the host rotates its exposure or exposes again after a restart
- **THEN** live chains stay live and ended chains stay ended

#### Scenario: Automatic start after a removal

- **WHEN** a paired client asks to start a chain after a device was removed, without saying a person asked
- **THEN** the server mints nothing and answers that a device was removed

### Requirement: Joining with an invite

A device SHALL join with an invite through the server's device signaling session, naming the invite id and proving the invite key over a dedicated label, the session id, and its fresh nonce. The host SHALL make an offer only for a live invite whose proof verifies, SHALL refuse a repeated nonce, and SHALL NOT let one invite join displace another in progress. It SHALL release the invite, unused, when that peer's connection is lost before it enrols, or when its channels have not opened within 20 seconds. The device SHALL verify the host's transport transcript against the host key in the invite before sending anything else.

#### Scenario: Expired, used, or ended invite

- **WHEN** a device joins with an invite that has expired, was used, or whose chain was ended
- **THEN** no transport is offered and nothing is enrolled

#### Scenario: Abandoned handshake

- **WHEN** a device joins with an invite and goes away before enrolling
- **THEN** the invite can be used again as soon as the loss is seen, and a second holder could not end the handshake while it was live

#### Scenario: Wrong server

- **WHEN** the host that answers does not hold the host key named in the invite
- **THEN** the device stops before sending its key, name, or enrolment proof

### Requirement: A refused invite is answered

When a join proof verifies against an invite the server knows but will not accept, the server SHALL answer with a refusal signed by its host key over the session id, invite id, and client nonce. The device SHALL treat only a refusal that verifies against its pinned host key as final. An unknown invite id or a proof that does not verify SHALL be answered with nothing.

#### Scenario: Refusal is told apart from an offline server

- **WHEN** a device presents a used invite to a reachable server
- **THEN** it learns at once that the invite was refused, and does not report the server as offline

#### Scenario: Relay forges a refusal

- **WHEN** a refusal does not verify against the pinned host key
- **THEN** the device ignores it

#### Scenario: Refusal meant for another device

- **WHEN** a relay delivers a refusal the server signed for another join's nonce
- **THEN** the device ignores it and keeps waiting for its own answer

### Requirement: Enrolment by invite

Enrolment SHALL be requested on the authenticated `api` lane with a proof, under a second label, binding the invite id, client nonce, server id, host public key, and the SHA-256 digest of the new device public key. The server SHALL take the invite id and nonce from its own record of the peer. It SHALL then, as one serialized step that rechecks the invite, consume it durably, enrol the device without a match code, and return the device id, a ticket bound to that peer, and a successor invite in the same chain.

#### Scenario: Live invite enrols one device

- **WHEN** a device presents a live invite with valid proofs
- **THEN** it is enrolled with its own key, connects without a match code, and receives a successor invite

#### Scenario: Substituted device key

- **WHEN** an enrolment proof made for one device key is sent with another
- **THEN** the server refuses and the invite remains unused

#### Scenario: Two enrolments at once

- **WHEN** two enrolment requests for one invite arrive together
- **THEN** exactly one device is enrolled

#### Scenario: Chain ends during the handshake

- **WHEN** a device is revoked after another peer joined by invite but before it enrolled
- **THEN** that enrolment is refused and the handshake is closed

### Requirement: An invited peer reaches enrolment only

Until its ticket is consumed, a peer joined by invite SHALL reach no endpoint other than enrolment by invite. A peer that did not join by invite SHALL NOT reach that endpoint, and no HTTP endpoint SHALL offer it.

#### Scenario: Invited peer tries another endpoint

- **WHEN** a peer joined by invite requests a device challenge, host context, or an invite
- **THEN** the server refuses

### Requirement: Synced records are encrypted on the device

Each record SHALL be encrypted with AES-256-GCM under a key derived from the account key, with the format version, account subject, and record id as associated data and a fresh random nonce, after padding the plaintext to one fixed size. The record id SHALL be a keyed digest of the server id.

#### Scenario: Store learns nothing about a server

- **WHEN** two servers with different names and origins are synced
- **THEN** their records have the same length and unrelated ids

### Requirement: Records are checked before use

A client SHALL accept a record only when it decrypts, matches its closed and bounded shape, its id matches its server id, and its session origin is exactly one the configured Session Server template produces. A record whose invite has expired SHALL still name its server. A record that fails SHALL be ignored without affecting others, and the client SHALL say how many it could not read.

#### Scenario: Altered record

- **WHEN** the store returns a record with a changed byte, or under another record's id
- **THEN** the client ignores it and still lists the others

#### Scenario: Record names a foreign origin

- **WHEN** a decrypted record names a loopback origin or one from another deployment
- **THEN** the client ignores it

#### Scenario: Store replays an old record

- **WHEN** the store returns an earlier version of a record whose invite was used
- **THEN** the server refuses that invite and nothing is enrolled

#### Scenario: Server away for a month

- **WHEN** a record's invite has expired
- **THEN** the server is still listed, and opening it on a new device says it needs a pairing link

### Requirement: Synced servers appear on a signed-in device

A signed-in device SHALL list synced servers it has not paired with beside its saved servers, marked as synced. Listing SHALL open no connection to a server the device has not paired with. Records SHALL be fetched at sign-in, at start, when the server list opens, and after a refused invite, and SHALL NOT be polled.

#### Scenario: Server appears

- **WHEN** a server is synced from one device and the user signs in on another
- **THEN** the second device lists it as synced without connecting to it

### Requirement: Opening a synced server enrols the device

Opening a synced server SHALL enrol this device with its invite, save an ordinary connection, store the successor record, and connect. A record with no invite SHALL be answered at once: the server needs a pairing link. When the invite is refused or the handshake is dropped, the client SHALL fetch the record again, allowing a short bounded wait for a successor, and retry once if it changed; otherwise it SHALL say the server needs a pairing link and keep the entry. An invite whose refusal never arrives, as through an older relay, SHALL end within a bounded time with a message that names the pairing link. A device that already holds a credential for the server, including one that was revoked, SHALL NOT use an invite until the user forgets that server.

#### Scenario: Second device opens a synced server

- **WHEN** the user opens a synced server on another signed-in device
- **THEN** it connects without a link or match code, and the stored record holds a successor invite

#### Scenario: Two devices race for one invite

- **WHEN** a device's invite was used by another device moments earlier
- **THEN** it fetches the successor and enrols with it

#### Scenario: No live invite remains

- **WHEN** the invite is refused and no newer record appears
- **THEN** the client says the server needs a pairing link and keeps the entry

### Requirement: Joining through sync is announced

When a device is enrolled by invite, the server SHALL record it in the audit log and tell every other connected client, naming the device, with **Revoke** and **Keep**. The notice SHALL persist across reconnects and restarts until answered. The server SHALL withhold it from the device that joined and SHALL refuse an answer from that device or from any other whose own join is unanswered. Desktop SHALL also raise a native notification for its own server.

#### Scenario: Notice reaches other clients

- **WHEN** a phone joins through sync while a laptop is connected
- **THEN** the laptop shows that the phone joined, with **Revoke** and **Keep**

#### Scenario: Revoke from the notice

- **WHEN** the user chooses **Revoke**
- **THEN** that device is revoked and its connections close

#### Scenario: A thief tries to hide the notice

- **WHEN** the device that joined asks for the notice or tries to answer it
- **THEN** the server does not show it and refuses the answer

### Requirement: Revoking a device ends sync for the server

Revoking any device or resetting server identity SHALL first end every invite chain on that server durably, then revoke, and SHALL report success only after both. If ending the chains cannot be saved, the revocation SHALL still take effect in memory, the server's connections under the old trust SHALL still close, and it SHALL be reported as failed to save. A device's unanswered join notice SHALL go with it. Desktop SHALL show and revoke its saved devices before it has exposed its server. The server SHALL stay in the account without an invite. A client connected to it SHALL say that new devices need a pairing link because a device was removed, SHALL advise signing a lost device out of the account, and SHALL offer **Allow**. Only a user choosing **Allow** SHALL start another chain.

#### Scenario: Revoked device tries to return

- **WHEN** a revoked device that is still signed in presents the invite it last stored or fetched
- **THEN** the server refuses it

#### Scenario: Restart between the two writes

- **WHEN** the server stops after ending the chains and before saving the revocation
- **THEN** no invite is live after it restarts

#### Scenario: Revoking before exposure

- **WHEN** Desktop has restarted, has not exposed its server, and the user revokes a saved device
- **THEN** the device is listed, is revoked durably, and stays revoked when the server is exposed

#### Scenario: Automatic refresh cannot undo a revocation

- **WHEN** a signed-in Desktop reconnects after a device was revoked
- **THEN** no invite is minted and the server shows that new devices need a pairing link

### Requirement: Clients use the account records store safely

A client SHALL reach the account records store only at the configured App Server, SHALL send its access token only in the authorization header, SHALL state the revision each write replaces, and SHALL treat every answer as untrusted input with bounded size and count. A user SHALL be able to delete all records held for the account, after being told that this does not remove paired devices. A device whose record is gone SHALL keep its connection, show it as not in the account, and SHALL NOT write it again until the user adds it or signs in again.

#### Scenario: Stale write

- **WHEN** a client writes over a revision it has not seen
- **THEN** the store refuses, and the client fetches the record before deciding what to do

#### Scenario: Deleting synced data

- **WHEN** the user confirms deleting synced data
- **THEN** every record for the account is deleted, paired devices keep working, and no device uploads its connections again by itself

### Requirement: Every connection is in the account while signed in

While signed in, a device SHALL add to the account every connection it holds that is reached through the configured hosted endpoints: at sign-in, and when it pairs a new one. It SHALL do so before it has an invite, and then ask each of those servers it can reach for one. Desktop SHALL add its own server once the user exposes it, under the computer's name, and SHALL NOT expose it to do so. A connection that cannot be added SHALL say why. A device that is not signed in SHALL add nothing.

#### Scenario: Signing in with saved connections

- **WHEN** a user with three hosted connections signs in
- **THEN** all three are in the account, including one whose server is off, and another signed-in device lists them

#### Scenario: Pairing while signed in

- **WHEN** a signed-in user pairs a new server in the web app or on Desktop
- **THEN** it is added to the account without another step, and a new device can open it without a link

#### Scenario: Exposing Desktop's own server

- **WHEN** a signed-in user exposes the server their Desktop runs
- **THEN** it is added under the computer's name, and until then it is not in the account

#### Scenario: Pairing while signed out

- **WHEN** a user who is not signed in pairs a server
- **THEN** nothing about it leaves the device

### Requirement: A rename reaches every device

Renaming a server on a signed-in device SHALL change its name in the account, and every other signed-in device that holds or lists it SHALL show the new name when it next reads the account. A rename made while offline SHALL be saved later, unless the server was renamed elsewhere meanwhile, in which case the name in the account SHALL stand. Desktop SHALL keep showing its own server as Local.

#### Scenario: Renamed on the phone

- **WHEN** the user renames a server in the web app and then opens the server list on Desktop
- **THEN** Desktop shows the new name

#### Scenario: Renamed offline

- **WHEN** a rename could not be saved and the device reads the account later
- **THEN** the new name is written to the account

### Requirement: A deletion reaches every device

Forgetting a server on a signed-in device SHALL say first that it is removed from all the user's devices, and SHALL then replace its record with an encrypted deletion that holds no invite or address. Another signed-in device that reads the deletion SHALL forget its saved connection and credential, waiting while a window shows that server. A client that can still reach the server SHALL end its invite chain. A deletion older than the device's own entry for that server SHALL be ignored. Pairing the server again SHALL add it again. A connection SHALL never be removed because its record is missing. A server's own Desktop SHALL keep it, end its chain, and leave it out of the account until the user exposes it again. Forgetting SHALL revoke no device on the server.

#### Scenario: Deleted on one device

- **WHEN** the user forgets a server on one signed-in device and another reads the account
- **THEN** the other no longer lists it, and an invite copied earlier enrols nobody once a client has reached the server

#### Scenario: Deleted while offline

- **WHEN** the account cannot be reached when the user forgets a server
- **THEN** it is gone from this device at once, and the deletion is written when the account is next read

#### Scenario: Store returns nothing

- **WHEN** the store returns an empty list to a device with saved connections
- **THEN** every connection stays on the device

#### Scenario: Store replays an old deletion

- **WHEN** a server was deleted, paired again, and the store returns the earlier deletion
- **THEN** the device keeps the server and writes its record again

### Requirement: An account is optional

Terminay SHALL be fully usable without an account. No surface SHALL open a sign-in prompt by itself, block or delay a feature on signing in, or repeat an invitation the user passed over. On Desktop the account SHALL have one page, **Sync**, always listed under this device in Settings. At the manager, sign-in SHALL be one quiet entry, shown wherever the deployment configures a provider. Both SHALL say, before the user signs in, that signing in adds this device's servers to the account. A device that is not signed in SHALL send no request to the identity provider or to the account records API.

#### Scenario: Guest pairs as usual

- **WHEN** a user who is not signed in opens a pairing link
- **THEN** pairing, approval, and connection run without any mention of an account and without a request to the identity provider

#### Scenario: Signed out on Desktop

- **WHEN** Desktop runs with nobody signed in
- **THEN** Settings lists **Sync** with a sign-in control, and no account request is made

#### Scenario: Deployment does not configure an account provider

- **WHEN** the hosted deployment has no account provider configured
- **THEN** the manager shows no sign-in entry and the account API answers as not found

### Requirement: The manager works from the keys it kept

After a reload the manager SHALL list, add, rename and delete synced servers with the keys it kept, without the identity provider. It SHALL NOT navigate to the provider by itself. When it holds an account and no keys, and the user opens a synced server or asks to check for servers, it SHALL request the key with a sign-in that shows no prompt while the provider session is live, and then continue what the user asked for. When the provider needs the user, the manager SHALL return to its list, say at the server the user pressed that signing in is needed to open it, and offer sign-in there.

#### Scenario: Reload, then rename

- **WHEN** a signed-in user reloads the manager and renames a server
- **THEN** the change is saved to the account and the provider is not visited

#### Scenario: Keys are missing

- **WHEN** a signed-in user whose browser has no saved keys opens a synced server
- **THEN** the key is recovered without a prompt and that server opens

#### Scenario: Provider session ended

- **WHEN** the provider answers that sign-in is required
- **THEN** the list is shown with the reason and a sign-in control at that server, no prompt opens by itself, and signing in goes on to open it

### Requirement: A changed account key is confirmed first

A device SHALL keep a check value derived from the account key. When a sign-in for the same account delivers a key that does not match, the device SHALL say the account's key changed, explain that a password reset does this, and neither read nor write a record until the user confirms with a deliberate action. Declining SHALL sign the device out. After confirmation the device SHALL write each server it holds again under the new key, and delete what it wrote under the earlier key once the new record is stored.

#### Scenario: Password was reset by someone else

- **WHEN** a sign-in delivers a different key from the one this device knows
- **THEN** no invite is encrypted under the new key unless the user confirms

#### Scenario: User confirms the change

- **WHEN** the user confirms
- **THEN** each server the device holds is written under the new key and its earlier record is deleted

### Requirement: An invite in the account is kept usable

When a signed-in device connects to a server in the account, it SHALL store a fresh invite if the record has none, or has one that was used, has expired, or has fewer than 20 days left, continuing the record's chain while that chain is live. A server that does not offer invites SHALL stay in the account without one.

#### Scenario: Ageing invite

- **WHEN** a device connects to a server in the account whose invite has fewer than 20 days left
- **THEN** it stores a fresh invite in the same chain

#### Scenario: A device failed before storing the successor

- **WHEN** the stored invite was used and no successor was stored
- **THEN** the next connection from a paired device stores a fresh one

#### Scenario: Server without invites

- **WHEN** a device connects to a server too old to mint an invite
- **THEN** the server stays listed on every device, and a new device is told it needs a pairing link

### Requirement: Storing a successor never undoes a deletion

When storing a successor conflicts, the client SHALL fetch the record. If it is gone, records a deletion, or already holds a different invite, the client SHALL discard its successor. Otherwise it SHALL replace only the invite's id, private key and expiry, and keep the rest of the record as it stands.

#### Scenario: The server was deleted meanwhile

- **WHEN** a device enrols and the server was deleted from the account before it stores the successor
- **THEN** the deletion stands

### Requirement: An action that fails says so where it was asked for

When something the user asked of a server or of the account does not finish, the client SHALL say so beside the control they used, in plain words, with what to do next, and SHALL keep it there until the user acts on it or it succeeds. A return from the identity provider SHALL end in the server opening, or in such a message, and never in an unchanged page. While an action is under way the client SHALL show that it is. A failure SHALL be told apart as: signing in is needed, the server is offline, the server needs a pairing link, or the account cannot be reached.

#### Scenario: Provider wants a sign-in while a server is opened

- **WHEN** the user opens a server in the account and the provider answers that they must sign in
- **THEN** that server's row says so and offers **Sign in**, which goes on to open it

#### Scenario: Server is offline

- **WHEN** the user opens a server in the account that cannot be reached
- **THEN** they are told that it is offline, by name, and can try again

#### Scenario: Account cannot be reached

- **WHEN** a rename cannot be saved to the account
- **THEN** the row says the change is on this device and will be saved later
