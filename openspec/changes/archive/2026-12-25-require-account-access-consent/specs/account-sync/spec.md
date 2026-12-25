## ADDED Requirements

### Requirement: Account access needs the server owner's consent

A server SHALL allow manual pairing only until its owner allows account access. It SHALL redeem an invite or mint its successor only while consent stands, and SHALL start, renew or keep a chain only while it stands for the account the request proves. Ending a chain SHALL need no proof. No paired device, background refresh, request after a revocation, or other account SHALL change consent. Pairing by link, QR code and match code, and reconnecting, SHALL work whether or not consent stands and whether or not anyone is signed in.

#### Scenario: Exposed server without consent

- **WHEN** a signed-in paired client asks an exposed server that was never allowed to start or renew a chain
- **THEN** the server mints nothing and answers that consent is required

#### Scenario: Another account

- **WHEN** a client of an account other than the approved one asks for an invite
- **THEN** the server mints nothing and consent is unchanged

#### Scenario: Manual pairing while signed out

- **WHEN** a user who is not signed in pairs a second device by link and match code
- **THEN** it connects and reconnects, and nothing about the server leaves either device

### Requirement: Consent is bound to one account by an opaque proof

The proof SHALL be an HMAC-SHA256 over a fixed label, the server id and the server's pinned host key, under a key derived from the account key. A server SHALL store only a digest of it, and SHALL receive no account key, token or subject. Proofs SHALL NOT be logged or audited. Consent SHALL survive a restart and a replaced exposure. Resetting the server identity SHALL end it.

#### Scenario: Server state

- **WHEN** the saved invite state of an allowed server is read
- **THEN** it holds a digest and neither the proof nor anything of the account

#### Scenario: Another server claims the same id

- **WHEN** a server with another host key claims the approved server's id and is shown a proof
- **THEN** that proof is refused by the approved server

#### Scenario: Consent moves to another account

- **WHEN** the owner allows a second account
- **THEN** every chain of the first ends and its stored invites enrol nobody

### Requirement: The owner is asked before anything is uploaded

Desktop SHALL ask "Allow access to <server> through your Puzed account?" when its server is exposed, a user is signed in, and the server has no answer yet: after the user exposes it, or after a later sign-in. The question SHALL name the signed-in account and the app server, say that account access enrols new devices without manual pairing, and offer **Keep manual pairing only** and **Enable account access**. It SHALL NOT open by itself at startup.

#### Scenario: Exposing while signed in

- **WHEN** a signed-in user exposes their server for the first time
- **THEN** the question is asked, and nothing about the server is uploaded before the answer

#### Scenario: Signing in after exposing

- **WHEN** a user exposes their server while signed out and signs in later
- **THEN** the question is asked then

#### Scenario: Declined

- **WHEN** the user chooses **Keep manual pairing only** and later signs in again
- **THEN** nothing is uploaded and the question is not asked again

#### Scenario: Keyboard and narrow window

- **WHEN** the question is shown
- **THEN** focus is inside it on **Keep manual pairing only**, Escape closes it without recording an answer until the next exposure or sign-in, and every control is reachable in a narrow window

### Requirement: The question explains what it grants

**How does this work?** SHALL explain encrypted single-use invitations, device keys that stay on their device, what a compromised account could do, and how turning access off differs from revoking a device, and SHALL link to DarkAuth in the system browser.

#### Scenario: Expanding the explanation

- **WHEN** the user expands **How does this work?**
- **THEN** all four points and the link are shown

### Requirement: Account access is reversible in Server Settings

The Local window's Settings SHALL show whether this computer's server allows account access, and SHALL turn it on and off, whether or not the server is exposed. A server allowed for another account SHALL say so and offer to allow the signed-in one. Declining that offer SHALL leave the other account's access as it was.

#### Scenario: Enabled after a decline

- **WHEN** the user who declined turns account access on in Settings
- **THEN** the server allows their account and is added to it if exposed

### Requirement: Clients learn eligibility before they upload

An admitted device SHALL be able to ask, with its ticket, whether the account it proves is allowed. A client SHALL add a server to the account only after an answer that it is. A server that cannot be reached, does not answer eligibility, or answers unclearly SHALL add nothing. Where a reached server answers that the account is not allowed, or does not answer eligibility, the client SHALL end the chain it knows and remove the account's record of it, keeping the saved connection and its credential.

#### Scenario: Server offline at sign-in

- **WHEN** a user signs in while a saved server cannot be reached
- **THEN** no record of it is written

#### Scenario: Server that does not answer eligibility

- **WHEN** a client reaches a server that does not answer about eligibility
- **THEN** it writes no record, removes the one it wrote earlier, and keeps the connection

### Requirement: Turning account access off ends it everywhere

Turning access off SHALL end every chain at once, durably, so that no invite enrols after a restart, and SHALL report a failure to save. It SHALL NOT revoke a device or cause any device to forget a connection or credential. The owner's client SHALL remove the account's record when the account can be reached, and try again until it has.

#### Scenario: Turned off with an invite outstanding

- **WHEN** the owner turns access off and the server restarts
- **THEN** a device presenting an earlier invite is refused

#### Scenario: Account unreachable

- **WHEN** access is turned off while the account cannot be reached
- **THEN** the record is removed the next time it can, and paired devices keep working

#### Scenario: Turning off during an enrolment

- **WHEN** access is turned off after a device joined by invite and before it enrolled
- **THEN** that enrolment is refused

### Requirement: A standalone administrator allows account access from the command line

A standalone server SHALL be off by default. A start refused for want of consent SHALL be kept, one per asking device and bounded in number, with a code and the device's name, and the client SHALL show that code. `terminay-server account-access` SHALL list the state and those requests, `account-access allow <code>` SHALL allow that account, and `account-access off` SHALL turn access off.

#### Scenario: Administrator allows a request

- **WHEN** a signed-in client asks and the administrator allows its code
- **THEN** that account's next request is granted and others are still refused

#### Scenario: Unknown code

- **WHEN** the administrator allows a code no request has
- **THEN** the command fails and consent is unchanged

## RENAMED Requirements

- FROM: `### Requirement: Every connection is in the account while signed in`
- TO: `### Requirement: Approved connections are in the account while signed in`

## MODIFIED Requirements

### Requirement: Approved connections are in the account while signed in

While signed in, a device SHALL add to the account a connection it holds that is reached through the configured hosted endpoints only after that server answers that the account is allowed, asking at sign-in, when it pairs a new one, and when it next reaches it. Desktop SHALL add its own server, under the computer's name, only once the user has exposed it and enabled account access, and SHALL NOT expose it to do so. A connection that cannot be added SHALL say why. A device that is not signed in SHALL add nothing.

#### Scenario: Signing in with saved connections

- **WHEN** a user with three hosted connections signs in, one server allowed, one not, and one off
- **THEN** only the allowed one is added to the account

#### Scenario: Pairing while signed in

- **WHEN** a signed-in user pairs a server that has not allowed the account
- **THEN** nothing about it is uploaded

#### Scenario: Exposing Desktop's own server

- **WHEN** a signed-in user exposes the server their Desktop runs
- **THEN** it is not in the account until they enable account access

#### Scenario: Pairing while signed out

- **WHEN** a user who is not signed in pairs a server
- **THEN** nothing about it leaves the device

### Requirement: Server invites

A server SHALL mint an invite only when consent stands for the account the request proves, and the request spends a connection ticket issued on that same peer to a device that is not revoked, or comes from its own Desktop host. An invite SHALL be an Ed25519 key pair with a random id, SHALL expire within 30 days, and SHALL enrol at most one device. The server SHALL store the id, public key, chain, and expiry durably, and SHALL return the private key exactly once and never store it.

#### Scenario: Unauthenticated peer asks for an invite

- **WHEN** a peer requests an invite without a valid ticket
- **THEN** the server refuses and mints nothing

#### Scenario: Revoked peer asks for an invite

- **WHEN** a device is revoked and then uses a channel it still has open to request an invite
- **THEN** the server refuses and mints nothing

#### Scenario: Request without a proof

- **WHEN** a client requests an invite without an account proof
- **THEN** the server mints nothing

### Requirement: An account is optional

Terminay SHALL be fully usable without an account. No surface SHALL open a sign-in prompt by itself, block or delay a feature on signing in, or repeat an invitation the user passed over. On Desktop the account SHALL have one page, **Sync**, always listed under this device in Settings. At the manager, sign-in SHALL be one quiet entry, shown wherever the deployment configures a provider. Both SHALL say, before the user signs in, that only servers that allow account access are added to the account. A device that is not signed in SHALL send no request to the identity provider or to the account records API.

#### Scenario: Guest pairs as usual

- **WHEN** a user who is not signed in opens a pairing link
- **THEN** pairing, approval, and connection run without any mention of an account and without a request to the identity provider

#### Scenario: Signed out on Desktop

- **WHEN** Desktop runs with nobody signed in
- **THEN** Settings lists **Sync** with a sign-in control, and no account request is made

#### Scenario: Deployment does not configure an account provider

- **WHEN** the hosted deployment has no account provider configured
- **THEN** the manager shows no sign-in entry and the account API answers as not found

### Requirement: An invite in the account is kept usable

When a signed-in device connects to a server in the account that allows it, it SHALL store a fresh invite if the record has none, or has one that was used, has expired, or has fewer than 20 days left, continuing the record's chain while that chain is live.

#### Scenario: Ageing invite

- **WHEN** a device connects to a server in the account whose invite has fewer than 20 days left
- **THEN** it stores a fresh invite in the same chain

#### Scenario: A device failed before storing the successor

- **WHEN** the stored invite was used and no successor was stored
- **THEN** the next connection from a paired device stores a fresh one

#### Scenario: Server without invites

- **WHEN** a device connects to a server that does not answer whether the account is allowed
- **THEN** no record of it is kept, and the connection stays on the device

#### Scenario: Server that stopped allowing the account

- **WHEN** a device connects to a server in the account that no longer allows it
- **THEN** the record is removed and no invite is asked for

### Requirement: A changed account key is confirmed first

A device SHALL keep a check value derived from the account key. When a sign-in for the same account delivers a key that does not match, the device SHALL say the account's key changed, explain that a password reset does this, and neither read nor write a record until the user confirms with a deliberate action. Declining SHALL sign the device out. After confirmation the device SHALL delete what it wrote under the earlier key and write again only the servers that allow the account under its new key.

#### Scenario: Password was reset by someone else

- **WHEN** a sign-in delivers a different key from the one this device knows
- **THEN** no invite is encrypted under the new key unless the user confirms

#### Scenario: User confirms the change

- **WHEN** the user confirms and a server's owner allows the account again
- **THEN** that server is written under the new key and its earlier record is deleted

### Requirement: A deletion reaches every device

Forgetting a server on a signed-in device SHALL say first that it is removed from all the user's devices, and SHALL then replace its record with an encrypted deletion that holds no invite or address. Another signed-in device that reads the deletion SHALL forget its saved connection and credential, waiting while a window shows that server. A client that can still reach the server SHALL end its invite chain. A deletion older than the device's own entry for that server SHALL be ignored. Pairing the server again SHALL add it again where the server allows the account. A connection SHALL never be removed because its record is missing. A server's own Desktop SHALL keep it, end its chain, and leave it out of the account until the user exposes it again. Forgetting SHALL revoke no device on the server.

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

### Requirement: Revoking a device ends sync for the server

Revoking any device or resetting server identity SHALL first end every invite chain on that server durably, then revoke, and SHALL report success only after both. If ending the chains cannot be saved, the revocation SHALL still take effect in memory, the server's connections under the old trust SHALL still close, and it SHALL be reported as failed to save. A device's unanswered join notice SHALL go with it. Desktop SHALL show and revoke its saved devices before it has exposed its server. After a revocation the server SHALL stay in the account without an invite, a client connected to it SHALL say that new devices need a pairing link because a device was removed, SHALL advise signing a lost device out of the account, and SHALL offer **Allow**. Only a user choosing **Allow**, where consent stands, SHALL start another chain. Resetting server identity SHALL also end consent.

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
