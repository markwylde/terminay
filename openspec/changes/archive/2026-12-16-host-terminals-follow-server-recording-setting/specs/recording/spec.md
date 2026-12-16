## ADDED Requirements

### Requirement: Host-created terminals follow the server recording setting

A terminal the host opens for itself, through MCP or a native folder launch, SHALL be recorded exactly when the server's own **Record new terminals** setting is on when it is created. The server's recording service SHALL start that recording before the shell's first output, and the Recordings timeline SHALL list it under the terminal's project. A recording that cannot start SHALL NOT stop the terminal starting.

#### Scenario: Automation run terminal
- **WHEN** an automation opens its run terminal
- **THEN** the automation's own recording choice decides whether it is recorded, not Record new terminals

#### Scenario: Setting off on the server
- **WHEN** Record new terminals is off in the server's settings and an agent opens a terminal through MCP
- **THEN** the terminal is not recorded

#### Scenario: Setting on on the server
- **WHEN** Record new terminals is on in the server's settings and an agent opens a terminal through MCP, or a folder is launched natively
- **THEN** the new terminal is recorded from before its first output and its recording is listed in the Recordings timeline under that terminal's project

#### Scenario: Setting turned off later
- **WHEN** Record new terminals is turned off while a host-opened terminal is being recorded, and the host then opens another terminal
- **THEN** the running recording continues and the new terminal is not recorded

#### Scenario: Recording cannot start
- **WHEN** Record new terminals is on and the recording for a host-opened terminal cannot start
- **THEN** the terminal still starts
