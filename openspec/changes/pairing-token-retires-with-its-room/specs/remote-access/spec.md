## ADDED Requirements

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
