## ADDED Requirements

### Requirement: Bounded pairing admission attempts

Every admission check on an active pairing room SHALL bound repeated wrong secrets. Both the non-consuming availability check and the consuming admission SHALL count a wrong secret as a failed attempt, and a room SHALL move to a `locked` state once its failed attempts reach the configured bound. A locked room SHALL be unavailable to every admission check and SHALL NOT return to an active state; it is replaced only by the room lifecycle's existing rotation or expiry. A correct secret SHALL NOT be counted as a failed attempt and SHALL leave the room active until the consuming admission spends it. A secret that is not a string or exceeds the length bound SHALL be refused without counting a failed attempt, because it can never be the one-time secret.

#### Scenario: Wrong secrets through the availability check lock the room

- **WHEN** a client presents wrong secrets to a pairing room's availability check repeatedly
- **THEN** each attempt is counted as a failed attempt and the room locks once the bound is reached
- **AND** further availability checks and consuming admissions report the room as unavailable

#### Scenario: A correct secret is not a failed attempt

- **WHEN** the availability check receives the room's correct secret
- **THEN** the room stays active and no failed attempt is recorded
- **AND** a later consuming admission with that secret still succeeds

#### Scenario: A locked room refuses both admission checks and is not revived

- **WHEN** a room is locked after bounded wrong secrets
- **THEN** the availability check and the consuming admission both reject it as unavailable
- **AND** the room never returns to an active state

#### Scenario: A malformed secret is refused without counting

- **WHEN** an admission check receives a secret that is not a string or is longer than the length bound
- **THEN** the attempt is refused as an invalid secret
- **AND** the room's failed attempts and state are unchanged

#### Scenario: A room locked while an approval is pending resolves it and registers no device

- **WHEN** a pairing room locks while an enrollment approval is pending
- **THEN** the pending request is resolved as expired and no device is enrolled
- **AND** the room stays unavailable
