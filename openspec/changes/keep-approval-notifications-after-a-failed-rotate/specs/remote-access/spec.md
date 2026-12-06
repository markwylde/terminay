## ADDED Requirements

### Requirement: A failed exposure replacement keeps the live exposure's host subscriptions

The host SHALL keep the approval notifications and status projections of the exposure currently serving until a replacement exposure's hosted signaling host has started. If that start fails, the host SHALL discard the replacement and the serving exposure SHALL keep raising approval notifications. Subscriptions SHALL never be left on a replacement the host did not return.

#### Scenario: A failed rotate still raises approval notifications

- **WHEN** the host rotates while it is exposed, the replacement's hosted signaling host cannot start, and a device then presents a pairing enrollment on the live exposure
- **THEN** the rotate reports its failure and the live exposure is still serving
- **AND** the host still raises the pending-approval notification for the requesting device

#### Scenario: A successful replacement moves the subscriptions

- **WHEN** the host replaces its exposure and the replacement's hosted signaling host starts
- **THEN** the host stops notifying for the replaced exposure and notifies for the replacement
- **AND** a later approval on the replacement is shown on the host

#### Scenario: An identity reset that cannot connect keeps the live exposure notifying

- **WHEN** the host resets identity while exposed and the replacement cannot connect to hosted signaling
- **THEN** the live exposure stays serving and its approval notifications are still delivered
- **AND** no replacement is left holding the host's subscriptions
