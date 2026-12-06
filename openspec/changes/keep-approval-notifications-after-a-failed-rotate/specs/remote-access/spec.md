## ADDED Requirements

### Requirement: Host notifications survive an exposure replacement that cannot start

While the host is exposed, replacing its exposure (a rotate or an identity reset) SHALL keep the approval notifications and status updates of the exposure it is serving until the replacement is ready to serve. If the replacement cannot start, the host SHALL discard it and the serving exposure SHALL keep showing pending approvals and status changes. The host SHALL NOT depend on a replacement that did not start to show those notifications.

#### Scenario: A failed rotate still shows a pending approval

- **WHEN** the host is exposed, a rotate's replacement cannot start, and a device then presents an enrollment on the serving exposure
- **THEN** the rotate reports its failure and the serving exposure is still exposed
- **AND** the host shows the pending-approval notification for the requesting device

#### Scenario: Resolving that approval still updates the host

- **WHEN** a failed rotate has left the serving exposure in place and the administrator resolves the pending approval
- **THEN** the host re-reads its status for that outcome

#### Scenario: A replacement that starts takes over the notifications

- **WHEN** the host replaces its exposure and the replacement starts
- **THEN** the replacement shows the pending-approval notifications from then on
- **AND** the replaced exposure is no longer serving
