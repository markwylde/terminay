## ADDED Requirements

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
