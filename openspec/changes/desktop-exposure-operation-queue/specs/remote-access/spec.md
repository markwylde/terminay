## ADDED Requirements

### Requirement: Desktop exposure operations run one at a time

Desktop SHALL run exposure operations one at a time, in the order requested, and a failed one SHALL NOT stop later ones. Stop, shutdown and an identity reset's revocations SHALL take effect when requested, without waiting. A toggle SHALL expose or stop according to the state when it is requested, counting a pending toggle as done. A stop or shutdown SHALL close every signaling host Desktop started, and after shutdown is requested none SHALL start.

#### Scenario: Stop requested while exposure is starting

- **WHEN** the administrator stops exposure before its signaling host has registered
- **THEN** that host is closed once it has registered and the server is not exposed

#### Scenario: Exposing again after that stop

- **WHEN** exposure is started, stopped and started again while the first signaling host is still registering
- **THEN** only the last host stays open
- **AND** shutting down closes it

#### Scenario: A first start that fails late

- **WHEN** exposure is started, stopped and started again, and the first registration fails
- **THEN** the later exposure is running with no error

#### Scenario: Stopping a start that fails

- **WHEN** the administrator stops exposure while it is starting and that start fails
- **THEN** the server is not exposed, no further signaling host is started and no error is shown

#### Scenario: Other operations while exposure is starting

- **WHEN** a pairing link, rotate or identity reset is requested before the signaling host has registered
- **THEN** it runs after the registration, and every replaced host is closed

#### Scenario: A failed operation

- **WHEN** a rotate fails
- **THEN** the operations requested after it still run

#### Scenario: Stop while an earlier operation is stalled

- **WHEN** exposure is stopped or shut down while a pairing link request is waiting on signaling
- **THEN** the signaling host is closed without waiting for that request

#### Scenario: Identity reset while an earlier operation is running

- **WHEN** identity is reset while another operation is still running
- **THEN** every paired device is revoked when the reset is requested

#### Scenario: Shutdown while exposure is starting

- **WHEN** Desktop shuts exposure down before the signaling host has registered
- **THEN** shutdown completes only after that host is closed
- **AND** a start requested afterwards registers no host
