## ADDED Requirements

### Requirement: Quitting waits for the terminal processes Desktop runs

While graceful shutdown holds the quit, Desktop SHALL wait until every terminal process it runs in its own process has ended and that end has been delivered. This SHALL include the process of a terminal closed just before the quit, and SHALL happen even when shutting down the local server failed. A terminal the session holder keeps SHALL NOT be ended by this wait.

#### Scenario: A shell that ignores SIGTERM
- **WHEN** the person quits while a terminal's shell ignores SIGTERM
- **THEN** no terminal process Desktop started is still running when Desktop exits
- **AND** Desktop exits with code 0

#### Scenario: A terminal closed just before the quit
- **WHEN** a terminal is closed and the person quits before its process has ended
- **THEN** Desktop waits for that process too

#### Scenario: The local server fails to shut down
- **WHEN** shutting down the local server fails during the quit
- **THEN** Desktop still ends the terminal processes it runs and waits for them
- **AND** the failure is still reported

#### Scenario: Terminals the session holder keeps
- **WHEN** the person quits keeping terminals that the session holder runs
- **THEN** those terminals keep running

### Requirement: The wait for terminal processes is bounded

Desktop SHALL hang up a terminal process that is still running once the local server has shut down, and SHALL kill one that has not ended one second later. On Windows, which has no hang-up, it SHALL end the process at once. The wait SHALL end as soon as the last process has ended, and SHALL last at most two seconds.

#### Scenario: A process that ignores the hang-up
- **WHEN** a terminal process has not ended one second after it was hung up
- **THEN** Desktop kills it, and the quit continues once it has ended

#### Scenario: A process that cannot be ended
- **WHEN** a terminal process has not ended two seconds after it was hung up
- **THEN** Desktop stops waiting and the quit continues

#### Scenario: Nothing left to wait for
- **WHEN** no terminal process Desktop started is still running
- **THEN** the quit continues at once
