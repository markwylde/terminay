## MODIFIED Requirements

### Requirement: Account access needs the server owner's consent

A server SHALL require the owner's consent to redeem an invite or mint its successor and consent for the proven account to start, renew or keep a chain. Ending a chain SHALL need no proof. Only local administration or an explicit first approval by a paired administrator SHALL change consent. Sign-in, reconnect, refresh and invite requests SHALL NOT grant it. Manual pairing by link, QR and match code and reconnect SHALL work regardless of sign-in or consent.

#### Scenario: Exposed server without consent

- **WHEN** a signed-in paired client asks an exposed server that was never allowed to start or renew a chain
- **THEN** the server mints nothing and answers that consent is required

#### Scenario: Another account

- **WHEN** a client of an account other than the approved one asks for an invite
- **THEN** the server mints nothing and consent is unchanged

#### Scenario: Manual pairing while signed out

- **WHEN** a user who is not signed in pairs a second device by link and match code
- **THEN** it connects and reconnects, and nothing about the server leaves either device

## ADDED Requirements

### Requirement: A paired administrator may confirm the first account remotely

For an eligible hosted server, Desktop SHALL ask after successful manual pairing while signed in and on **Add**. Only confirmation for the same signed-in account and pinned server SHALL send approval. The server SHALL require a fresh ticket of the same live, unrevoked administrative device peer, a valid account proof, an undecided policy and no revocation hold at commit. Only local administration SHALL override a refusal or change accounts.

#### Scenario: Trusted confirmation

- **WHEN** the server offers first approval
- **THEN** Desktop's own dialog names the server, account and app server, explains that devices can join without a match code, and offers **Cancel** and **Enable account access**

#### Scenario: Add confirms and syncs

- **WHEN** the user confirms Add for an undecided server
- **THEN** the server saves that account's approval and Desktop syncs it immediately

#### Scenario: Cancel after pairing

- **WHEN** a signed-in user cancels the offer after pairing
- **THEN** the connection remains usable, no approval or upload occurs and reconnect does not ask again

#### Scenario: Policy changes while deciding

- **WHEN** an administrator turns access off or allows another account before approval reaches the server
- **THEN** the server refuses the remote change and preserves its decision

#### Scenario: Lost authority

- **WHEN** a device is revoked or presents another peer's ticket
- **THEN** it cannot allow an account
