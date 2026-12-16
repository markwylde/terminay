## ADDED Requirements

### Requirement: A terminal still starting holds its place

A terminal SHALL count toward the server's terminal session limit and SHALL hold its session id from the moment it is requested until it has opened or failed to open. Terminals requested at the same time SHALL NOT together exceed the session limit or share a session id. A terminal that fails to open SHALL give its place back.

#### Scenario: Terminals opened together at the session limit
- **WHEN** two terminals are requested together and only one more fits within the session limit
- **THEN** one terminal opens
- **AND** the other fails with `session_limit` without starting a process

#### Scenario: Terminals opened together with the same id
- **WHEN** two terminals with the same session id are requested together
- **THEN** one terminal opens
- **AND** the other fails with `session_exists` without starting a process

#### Scenario: A terminal that fails to open
- **WHEN** one place is left under the session limit and a terminal's process fails to start
- **THEN** a new terminal with the same session id opens

### Requirement: Shutdown ends a terminal that is still starting

Once the server's terminal service begins shutting down, a terminal whose process is still starting SHALL be ended: its process SHALL be killed as soon as it starts, and opening the terminal SHALL fail with `service_shutdown`. This SHALL hold for a shutdown that ends terminals and for one that lets running terminals go for the next server. A shutdown that ends terminals SHALL also wait, for at most one second and alongside ending the running terminals, for processes still starting.

#### Scenario: Quitting while a terminal is starting
- **WHEN** a terminal's process is still starting when the server ends its terminals, and it starts within the wait
- **THEN** the process is killed before shutdown completes
- **AND** opening the terminal fails with `service_shutdown`

#### Scenario: A process that starts after shutdown's wait
- **WHEN** a terminal's process starts only after shutdown's wait has ended
- **THEN** the process is killed as soon as it starts
- **AND** opening the terminal fails with `service_shutdown`

#### Scenario: Restarting the server while a terminal is starting
- **WHEN** a terminal's process is still starting when the server lets its running terminals go for the next server
- **THEN** shutdown does not wait for it
- **AND** the process is killed as soon as it starts, so no terminal that failed to open is recovered by the next server
- **AND** opening the terminal fails with `service_shutdown`

#### Scenario: Ending terminals and then letting them go
- **WHEN** the server ends its terminals and then lets them go for the next server while a terminal's process is still starting
- **THEN** the process is killed as soon as it starts
