## MODIFIED Requirements

### Requirement: Settings tools

`get_settings` SHALL return the server's settings, as the Settings window shows them. `update_settings` SHALL change one or more server settings, validated exactly as the Settings window validates them, and SHALL apply them to every client as a change made in Settings does. Both SHALL reach only settings the server owns. A device's own presentation settings, such as theme, font and keyboard shortcuts, SHALL NOT be reachable. The following SHALL be excluded from both tools:

- the Terminay MCP settings, including the Enable Terminay MCP switch and every MCP permission policy;
- stored credentials, including connection-profile credentials, the credentials of connected MCP servers, API keys and pairing keys;
- Remote Access settings;
- recording settings;
- shell and shell profile settings, which the shell profile tools manage.

`get_settings` SHALL omit excluded settings entirely. It SHALL NEVER return a stored credential or any part of one. `update_settings` SHALL refuse a request naming an excluded or unknown setting with a bounded error naming the setting, and SHALL apply nothing from that request. An invalid value SHALL be refused in the same way.

A path SHALL name a setting only through the settings' own values. `update_settings` SHALL refuse, as an unknown setting, a path with a `__proto__`, `prototype` or `constructor` segment, and a path through a name every object inherits. Where the permission policy asks, such a request SHALL be refused before the user is asked. It SHALL change nothing in the server under any policy.

#### Scenario: Changing scrollback

- **WHEN** a workspace-reach caller calls `update_settings` setting scrollback to 10000, and the request is permitted
- **THEN** every client's terminals use 10000 lines of scrollback and Settings shows 10000

#### Scenario: Raising its own permissions

- **WHEN** a workspace-reach caller calls `update_settings` naming the Full Automation Management policy or the Enable Terminay MCP switch
- **THEN** the call fails naming that setting and nothing changes

#### Scenario: Reading settings

- **WHEN** a workspace-reach caller calls `get_settings`
- **THEN** the result has no MCP, Remote Access, recording or shell profile settings, and no credential

#### Scenario: One bad key in a batch

- **WHEN** `update_settings` names scrollback and a Remote Access setting together
- **THEN** the call fails naming the Remote Access setting, and scrollback is unchanged

#### Scenario: Path through a prototype

- **WHEN** the policy asks and a workspace-reach caller calls `update_settings` naming scrollback and `activityIndicators.__proto__.toString`
- **THEN** the call fails naming that path, no approval prompt is raised, and neither the settings nor any object in the server changes

#### Scenario: Inherited name

- **WHEN** a permitted `update_settings` names `agentIntegration.harnesses.toString`
- **THEN** the call fails saying that is not a setting, and nothing changes
