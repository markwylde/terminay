## ADDED Requirements

### Requirement: Every Settings category is built from shared parts in cards
Every Settings category SHALL be built from the shared parts. Each group of settings SHALL have its name above a card that holds its rows, and no label, help, description or empty message SHALL sit on the bare page. A setting with fixed options SHALL be the shared choice, an on/off setting a switch, and states SHALL use the shared status marks. A collection SHALL keep its list beside the open item when there is room.

#### Scenario: Shell profiles
- **WHEN** the user opens Shell on a server
- **THEN** the defaults, the search and each group of profiles are in cards, and "Default shell profile" is a shared choice

#### Scenario: Nothing to list
- **WHEN** no MCP servers are connected
- **THEN** "No servers are connected." is shown inside the "Connected MCP servers" card

### Requirement: Destructive actions in Settings ask first
An action in Settings that deletes, removes, resets, revokes or uninstalls SHALL ask before it acts, through the shared confirmation unless that action's own requirement specifies its confirmation. The confirmation SHALL name the thing and say what is lost. Cancelling SHALL change nothing. An action that cannot run SHALL be shown off with the reason.

#### Scenario: Deleting a shell profile
- **WHEN** the user chooses "Delete…" from a custom profile's More menu and confirms
- **THEN** the profile is deleted

#### Scenario: A profile in use
- **WHEN** a custom profile is the server default
- **THEN** "Delete…" in its More menu is off and says to choose another default first
