# lost-device-response Specification

## Purpose

Let the owner of a lost paired device stop it: what each action does and does not do, revoking it server by server, and an honest result for each.

## Requirements

### Requirement: A lost device has a guided checklist

Settings SHALL offer **Lost a device?** beside this server's trusted devices and in Sync. The checklist SHALL separately describe stopping future enrolment, ending account sessions, and revoking the access a server has granted, and SHALL say for signing out, ending a Puzed session, forgetting a server, deleting account data and revoking on a server what the lost device can still reach afterwards, including while it or a server is offline. It SHALL tell the reader not to forget a server before revoking on it, and to allow new devices again only after securing the account.

#### Scenario: Opening from either place

- **WHEN** the user chooses **Lost a device?** in Remote access or in Sync
- **THEN** the checklist shows the three kinds of action and what stays reachable after each

### Requirement: Account sessions are ended at Puzed and never claimed

The checklist SHALL link to `https://auth.puzed.com/security` for ending account sessions. It SHALL NOT state that any session has ended, SHALL NOT change the account provider's settings, and SHALL say that ending a session leaves server access in place.

#### Scenario: Following the link

- **WHEN** the user follows the session link
- **THEN** that address opens in their browser and the checklist still says it cannot confirm that a session ended

### Requirement: Each known server lists its own trusted devices

The checklist SHALL list the window's server and every other server the window is given, and SHALL read each one's trusted devices with this device's own trust on it, independently of the others. A device SHALL be listed with when it was added, when it was last seen, a short form of its identity, and whether it joined through sync and is unanswered, newest first. The device reading SHALL be marked and SHALL NOT be offered for revocation. A server that is in the account and has never been opened here SHALL NOT be opened or enrolled with, and SHALL be shown as unavailable.

#### Scenario: A server that cannot say which device is reading

- **WHEN** another computer's server marks no device as the one reading and the user chooses to revoke one
- **THEN** the confirmation warns that revoking the device in use loses access

#### Scenario: A window that may not reach another server

- **WHEN** the window runs a bundle that a server supplied
- **THEN** only the window's own server is read, and each other server says to open the checklist there

#### Scenario: Two servers

- **WHEN** the client knows two reachable servers
- **THEN** each is listed with its own trusted devices

#### Scenario: Duplicate names

- **WHEN** two devices share a name, on one server or across two
- **THEN** each is a separate entry told apart by its dates and identity, and choosing one affects no other

#### Scenario: A server only in the account

- **WHEN** a saved server is in the account and was never opened on this computer
- **THEN** no connection is made to it and it is shown as unavailable

### Requirement: Revocation is one device on one server

Revoking from the checklist SHALL first name the device and the server and state what will happen there, and SHALL use that server's existing device revocation. It SHALL change no other server and no other device, and SHALL give the account no authority over any server.

#### Scenario: Confirming the scope

- **WHEN** the user chooses to revoke a device and then cancels
- **THEN** nothing is revoked

#### Scenario: Revoked device is refused

- **WHEN** a device is revoked and then tries to reconnect, or presents an invite it kept, including after the server restarts
- **THEN** the server refuses it

#### Scenario: Other pairings are unaffected

- **WHEN** one device is revoked
- **THEN** devices paired by hand with that server stay trusted

### Requirement: Outcomes are per server and truthful

Each server SHALL show its own outcome: revoked, not confirmed because it is offline or did not answer, unavailable, permission denied, or failed. **Revoked** SHALL be shown only after the server answered and no longer lists the device. The checklist SHALL offer **Retry** wherever a server was not read or a revocation was not confirmed, SHALL NOT report success for all servers together, SHALL say that it cannot speak for servers this client does not know, and SHALL say how to revoke from a trusted computer. It SHALL NOT forget any server or credential, and SHALL NOT write device or server identities to logs or diagnostics.

#### Scenario: Confirmed revocation

- **WHEN** the user confirms and the server answers without that device
- **THEN** that server shows it revoked and no other server or device changes

#### Scenario: The answer is lost

- **WHEN** the connection closes before the server answers a revocation
- **THEN** it shows the revocation as not confirmed, with **Retry**

#### Scenario: Offline server

- **WHEN** one saved server cannot be reached
- **THEN** it shows that nothing was revoked there, with **Retry**, and the other servers still list their devices

#### Scenario: Partial failure

- **WHEN** revocation succeeds on one server and fails on another
- **THEN** each server shows its own outcome

#### Scenario: Permission denied

- **WHEN** a server refuses this device
- **THEN** it shows permission denied and nothing as revoked

#### Scenario: Retry after the server returns

- **WHEN** the user chooses **Retry** once an offline server is reachable
- **THEN** it lists its devices, or performs the revocation and shows the result

#### Scenario: A revocation the server could not save

- **WHEN** a server reports that it could not complete a revocation
- **THEN** it shows failed, and **Retry** sends the revocation again even if the device is no longer listed

### Requirement: Account actions say that they revoke nothing

Signing out, forgetting a server that is in the account, and deleting account data SHALL each say, where the action is offered or confirmed, that it revokes no device's access to a server.

#### Scenario: Forgetting a server in the account

- **WHEN** the user is asked to confirm forgetting it on all their devices
- **THEN** the question says that devices which already opened it keep access until revoked there

#### Scenario: Sign-out and deletion

- **WHEN** the user reads the sign-out row or the delete-account-data row and confirmation
- **THEN** each says that no server access is revoked
