## ADDED Requirements

### Requirement: Pending device challenges are bounded per device

The server SHALL bound the pending device challenges it holds for one device and
SHALL refuse to mint another challenge for a device that has reached its own
bound. The bound SHALL be per device, so a device at its bound does not prevent
the server from minting a challenge for any other device.

#### Scenario: A device at its bound is refused

- **WHEN** a device that has reached its pending-challenge bound requests another challenge
- **THEN** the server refuses it and names the challenge limit

#### Scenario: A device at its bound does not lock out another device

- **WHEN** one device has reached its pending-challenge bound and another device requests a challenge
- **THEN** the server mints the challenge for the other device

#### Scenario: An expired challenge stops counting toward the bound

- **WHEN** a device's pending challenge has passed its expiry and the device requests another
- **THEN** the expired challenge no longer counts toward the bound and the server mints the challenge

### Requirement: A device challenge is single-use

The server SHALL spend a challenge on the first verify attempt against it,
whether that attempt succeeds or fails, so a failed attempt cannot leave the
challenge pending until it expires. An attempt that names a different device or
session origin SHALL NOT spend the challenge.

#### Scenario: A failed verify spends the challenge

- **WHEN** a device presents a challenge with a signature that does not verify
- **THEN** the server rejects the attempt and the challenge is no longer pending

#### Scenario: A verify that does not match the challenge does not spend it

- **WHEN** a verify attempt names a device or session origin other than the one the challenge belongs to
- **THEN** the server rejects the attempt and the challenge is still pending for its own device and origin
