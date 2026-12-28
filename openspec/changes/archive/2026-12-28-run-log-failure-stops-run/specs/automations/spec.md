## MODIFIED Requirements

### Requirement: Run command action

A run-command action SHALL run a user-given command line in a new terminal in the automation terminal space, using a chosen shell profile and a working directory chosen on the automation, which defaults to the user's home directory and never to a project root. The run SHALL end when the command's process exits, and the run's outcome SHALL be the exit code. A run SHALL have a maximum duration set on the automation, with a default of one hour; a run that exceeds it SHALL be stopped and logged as timed out. A failed start SHALL leave no command running.

#### Scenario: Scheduled script

- **WHEN** an hourly automation runs `~/bin/fix-conflicted-prs.sh`
- **THEN** the script runs in a new automation terminal in the configured working directory and the run is logged with its exit code

#### Scenario: Run exceeds its maximum duration

- **WHEN** a run is still going when its maximum duration elapses
- **THEN** the run is stopped and logged as timed out

#### Scenario: Run log cannot be written

- **WHEN** writing the run log fails just after a run's terminal started, such as on a full disk, even if later writes fail too
- **THEN** the command is stopped, and once its process exits the run ends as failed and the automation has no run in progress

#### Scenario: Terminal of a failed start

- **WHEN** a run fails to start after its terminal was shown
- **THEN** the terminal is closed once its process exits, unless the automation keeps terminals after a run

#### Scenario: Terminal cannot be shown

- **WHEN** a run's terminal cannot join the automation terminal space
- **THEN** its command is stopped and the run links no terminal

#### Scenario: Run log write is slow

- **WHEN** a run's maximum duration elapses while the run log write after its start is still pending
- **THEN** the command is stopped, and the run is logged as timed out once the write completes

#### Scenario: Command ignores the close

- **WHEN** a failed start's command does not exit when its terminal is closed
- **THEN** the run stays in progress, can be stopped, and no scheduled run starts beside it

#### Scenario: Command exits during a slow write

- **WHEN** a command exits successfully within its maximum duration while the run log write is pending past it
- **THEN** the run is logged as succeeded
