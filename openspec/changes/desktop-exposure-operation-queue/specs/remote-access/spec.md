## ADDED Requirements

### Requirement: Desktop exposure operations run one at a time

Desktop SHALL run exposing, stopping exposure, rotating, creating a pairing link, resetting identity and shutting exposure down one at a time, in the order they are requested. Each SHALL act on the state the one before it left, except that whether a toggle exposes or stops is decided when it is requested: the opposite of the last request still pending, otherwise of the current state. A failed operation SHALL NOT stop later ones from running. Every signaling host Desktop starts SHALL be closed by a later stop or shutdown. Once shutdown is requested, Desktop SHALL NOT start a signaling host.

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

#### Scenario: Shutdown while exposure is starting

- **WHEN** Desktop shuts exposure down before the signaling host has registered
- **THEN** shutdown completes only after that host is closed
- **AND** a start requested afterwards registers no host
