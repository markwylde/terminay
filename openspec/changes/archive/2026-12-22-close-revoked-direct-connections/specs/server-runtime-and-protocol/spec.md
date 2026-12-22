## ADDED Requirements

### Requirement: Device connections on the server's own listener

A connection a device opens on the server's own listener SHALL be a live connection of that device. It SHALL appear in the connections list under the device while it is open, device revocation SHALL close it, and closing any of the device's connections from the list SHALL close all of them while the device stays trusted. A connection for a device that is not trusted at the moment it is admitted SHALL be closed without serving any request.

#### Scenario: Revoking a connected device

- **WHEN** a device with open connections on the server's own listener is revoked
- **THEN** each of those connections closes, none answers a further request, and a ticket issued to the device before revocation opens no connection
- **AND** connections of other devices and of the administrator stay open

#### Scenario: Resetting the server identity

- **WHEN** the server identity is reset while a device has a connection open on the server's own listener
- **THEN** that connection closes once the reset has been answered

#### Scenario: Revocation during admission

- **WHEN** a device is revoked after its ticket is accepted and before its connection is admitted
- **THEN** the connection is closed, serves no request, and is not listed

#### Scenario: Listing a connected device

- **WHEN** a device has a connection open on the server's own listener
- **THEN** the connections list shows it with the device's identity and name until it ends
- **AND** stopping exposure leaves it listed while it stays open

#### Scenario: Closing a listed connection

- **WHEN** the administrator closes one of a device's connections from the connections list
- **THEN** every connection the device has open closes, over any route, and the device can sign in again
