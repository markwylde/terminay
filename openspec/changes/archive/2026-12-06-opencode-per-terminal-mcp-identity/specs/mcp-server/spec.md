## ADDED Requirements

### Requirement: The OpenCode registration never holds a terminal's capability

The OpenCode MCP install target SHALL NOT write a `TERMINAY_CONTROL_TOKEN` or `TERMINAY_CONTROL_SOCKET` value into opencode's user configuration; a terminal's capability SHALL reach the Terminay MCP server only through the environment the server process inherits from that terminal. When a `terminay` entry, in `mcp` or in `mcp.servers`, carries either variable in its `environment`, even as an empty string, registration status SHALL report the entry as changed, whatever the other entry holds.

#### Scenario: A persisted token is reported

- **WHEN** the `terminay` entry in opencode's configuration carries `TERMINAY_CONTROL_TOKEN` in its `environment`
- **THEN** the OpenCode target reports the registration as changed, without showing the token

#### Scenario: A persisted token in the servers layout is reported

- **WHEN** the `terminay` entry sits under `mcp.servers` and carries `TERMINAY_CONTROL_TOKEN`
- **THEN** the OpenCode target reports the registration as changed

#### Scenario: Install never writes a capability

- **WHEN** Terminay registers with OpenCode and the MCP server command it is given carries `TERMINAY_CONTROL_TOKEN` or `TERMINAY_CONTROL_SOCKET`
- **THEN** the written `terminay` entry carries neither

### Requirement: Install and repair remove a persisted terminal capability

When the user installs, repairs or removes the OpenCode registration and a `terminay` entry, in `mcp` or in `mcp.servers`, carries `TERMINAY_CONTROL_TOKEN` or `TERMINAY_CONTROL_SOCKET` in its `environment`, the target SHALL remove those variables, dropping `environment` when nothing else is left in it, even when it otherwise refuses to change the entry. Apart from that removal and the registration itself, the file SHALL stay unchanged. A `mcp.servers` entry SHALL otherwise be left as it is: after the removal the action SHALL succeed with a message that the layout still needs review, and status SHALL then report the entry as unavailable. No value of either variable SHALL appear in any message, status or log.

#### Scenario: Install removes a persisted token

- **WHEN** the user installs the OpenCode registration and an otherwise matching `terminay` entry carries `TERMINAY_CONTROL_TOKEN`
- **THEN** the written configuration has no `TERMINAY_CONTROL_TOKEN`, other configuration is preserved, and status reports installed

#### Scenario: Repair of a servers-layout entry

- **WHEN** the user repairs a `mcp.servers.terminay` entry carrying `TERMINAY_CONTROL_SOCKET` and `TERMINAY_CONTROL_TOKEN`
- **THEN** both are removed, `environment` is dropped, the action reports that the layout still needs review, and status reports unavailable

#### Scenario: Other environment is kept

- **WHEN** the entry's `environment` also holds `ELECTRON_RUN_AS_NODE`
- **THEN** that variable stays

#### Scenario: Both layouts at once

- **WHEN** opencode's configuration has a `mcp.servers.terminay` entry without a capability and a `mcp.terminay` entry carrying `TERMINAY_CONTROL_TOKEN`
- **THEN** status reports changed, and install removes the token from `mcp.terminay` and reports that the `mcp.servers` layout still needs review

#### Scenario: Removing a registration that carries a capability

- **WHEN** the user removes the OpenCode registration and its entry matches Terminay's apart from a persisted `TERMINAY_CONTROL_TOKEN`
- **THEN** the entry is removed; an entry that differs otherwise is refused but loses the token
