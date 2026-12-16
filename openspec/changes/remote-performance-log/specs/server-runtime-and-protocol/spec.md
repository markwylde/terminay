## ADDED Requirements

### Requirement: Server performance snapshot

Every Terminay Server SHALL advertise the `server-performance.v1` capability and answer its `server-performance.snapshot` query for any authenticated connection with read scope. The server SHALL measure only when asked, measuring its own process over one window of at most one second and reading the process table before and after it under a bounded deadline, SHALL share one measurement between concurrent requests, and SHALL NOT sample on a timer between requests. CPU percent SHALL be a percent of one CPU over that window.

#### Scenario: Snapshot contents

- **WHEN** a read-scoped client queries `server-performance.snapshot`
- **THEN** it receives the measurement time, the server process's CPU percent, resident memory, used heap, and event-loop delay, and whether per-terminal disk counters are available
- **AND** one entry per terminal session with its session and project identity and either its shell process tree's CPU percent, resident memory, disk read and write rates, and process count, or an unavailable outcome naming why

#### Scenario: Nothing identifying

- **WHEN** the snapshot is answered
- **THEN** no entry carries a terminal title, command line, argument, working directory, environment value, PTY byte, file path, or another host process

#### Scenario: Measured over the window

- **WHEN** a terminal is busy and the snapshot is the first one the server has answered
- **THEN** its CPU percent reflects its use during the measurement window rather than zero

#### Scenario: Unreadable or ended terminal

- **WHEN** a session's process tree cannot be read, or the session is not running
- **THEN** that session reports an unavailable outcome naming why rather than a zero or stale value

#### Scenario: Measured only when asked

- **WHEN** no client queries the snapshot
- **THEN** the server takes no performance measurements

#### Scenario: Concurrent requests

- **WHEN** two clients query the snapshot while a measurement is in progress
- **THEN** both receive the result of that one measurement

#### Scenario: Bounded session list

- **WHEN** the server has more terminal sessions than the snapshot's bound
- **THEN** the snapshot lists sessions up to the bound and states how many it left out

#### Scenario: Automation space withheld

- **WHEN** a connection that did not negotiate automations queries the snapshot
- **THEN** sessions in the automation space are not listed, take no place in the bound, and are not counted as left out

#### Scenario: Credential bound to a project or session

- **WHEN** a connection whose credential is bound to one project or one terminal session queries the snapshot
- **THEN** it lists only that project's sessions or that one session, as the terminal listing would
