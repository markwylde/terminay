## ADDED Requirements

### Requirement: Project handle lifetime
A project handle SHALL be valid only until the server restarts. A workspace-reach call whose project handle does not resolve SHALL fail as not found, change nothing, and say that handles do not last across a server restart and that `list_projects` gives current ones. The refusal SHALL be the same whether the handle is unknown or from an earlier server run, and SHALL disclose nothing about any project. The descriptions of `list_projects` and `open_terminal` SHALL tell agents not to store handles.

#### Scenario: Handle from before a restart
- **WHEN** a bot calls `open_terminal` with a project handle it saved before the server restarted
- **THEN** the call fails as not found, says to call `list_projects`, and no terminal opens

#### Scenario: Unknown handle
- **WHEN** a workspace-reach caller names a well-formed handle that never existed
- **THEN** it receives the same refusal as for a handle from an earlier server run
