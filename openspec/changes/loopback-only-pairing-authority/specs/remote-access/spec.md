## ADDED Requirements

### Requirement: HTTP pairing authority is loopback-only

The authenticated HTTP listener SHALL grant pairing authority only to a peer whose kernel-reported connection address is loopback. Pairing authority means device enrolment with pairing material, and the pairing token presented as a bearer. The rule SHALL hold whatever host the listener is bound to and whatever headers the request carries. Any other peer SHALL be refused before its request body is read. A device on another machine SHALL pair only through the approved transport path.

#### Scenario: A network peer with a captured direct QR cannot enrol over HTTP

- **WHEN** a server exposed with `--expose direct` binds its listener off loopback, and a peer connecting from a non-loopback address posts a valid pairing secret to `/api/devices/enroll`
- **THEN** the listener refuses with 403, no device is enrolled, no ticket is returned, and the pairing room is not consumed

#### Scenario: Any off-loopback bind refuses network enrolment

- **WHEN** the listener is bound to a wildcard or LAN address without direct exposure, and a non-loopback peer posts pairing material to `/api/devices/enroll`
- **THEN** the listener refuses with 403 and the host's enrolment authority is never consulted

#### Scenario: Headers cannot make a network peer loopback

- **WHEN** a non-loopback peer sends an `Origin` the listener otherwise admits (`null`, `file://`, same-origin, or an allowed web origin), or a `Host` or `X-Forwarded-For` naming a loopback address
- **THEN** it is refused pairing authority exactly as without those headers

#### Scenario: Refusal spends no pairing attempt

- **WHEN** a non-loopback peer posts a wrong, malformed, or oversized enrolment to `/api/devices/enroll`
- **THEN** the listener refuses with 403 without reading the body, and the pairing room's failed-attempt count is unchanged

#### Scenario: The pairing token is not a network bearer

- **WHEN** a peer connecting from a non-loopback address opens the protocol stream, or makes an authenticated HTTP request, with the pairing token as its credential
- **THEN** the listener refuses it as unauthorized

#### Scenario: Same-machine pairing authority still works

- **WHEN** a peer connecting from a loopback address posts a valid pairing secret to `/api/devices/enroll`, or opens the protocol stream with the pairing token while it is valid
- **THEN** the device is enrolled with a one-use ticket that opens the protocol stream, or the stream opens, exactly as before

#### Scenario: Every loopback form counts as loopback

- **WHEN** a peer address is in `127.0.0.0/8`, is `::1`, or is an IPv4-mapped `127.0.0.0/8` address
- **THEN** the listener treats it as loopback, and treats any other address as not loopback

#### Scenario: An unreadable peer address is refused pairing authority

- **WHEN** the listener cannot read the peer address of a request that presents pairing material
- **THEN** it refuses that request exactly as for a non-loopback peer
