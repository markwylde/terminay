## MODIFIED Requirements

### Requirement: Default selectors and discovered-profile actions

Default selectors SHALL contain only System default and durable custom profiles.
A discovered profile MUST NOT be stored directly as a server or project default.
In Shell settings a discovered profile SHALL offer **Use once** and **Copy to
custom profile**. The server default selector SHALL explain that a discovery
must be copied to a custom profile before it can become the default.

#### Scenario: Launch a discovered shell from Shell settings

- **WHEN** the user chooses **Use once** with the workspace's active, started project on the server shown in Settings
- **THEN** one terminal launches on the shown server with the chosen shell in that project using the normal working-directory policy, and the profile catalogue and server and project defaults remain unchanged

#### Scenario: No active project on the Settings server

- **WHEN** the workspace's active project is absent, belongs to another server, or awaits its start choice
- **THEN** **Use once** is unavailable and the page explains how to open or finish starting a project on the shown server

#### Scenario: A one-time launch is refused

- **WHEN** the shown server refuses the one-time launch
- **THEN** Shell settings shows an inline launch error and leaves the profile catalogue and defaults unchanged

#### Scenario: Discovered profile in a default selector

- **WHEN** the user views a default selector before saving a discovered shell as a custom profile
- **THEN** the discovery is absent from the selector, and a saved copy appears as an independent, selectable custom profile
