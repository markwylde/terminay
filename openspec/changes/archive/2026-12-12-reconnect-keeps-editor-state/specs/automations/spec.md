## ADDED Requirements

### Requirement: A reconnect keeps automation tabs as they were
When a server's connection is replaced or drops while the server stays attached, the automations, runs and missed records read from it SHALL stay on show until the new connection answers, and SHALL then be replaced by what it answers. An editor or new automation tab SHALL keep its fields, including unsaved edits, through the reconnect, and SHALL NOT fall back to a loading placeholder.

#### Scenario: Typing through a link blip
- **WHEN** a person has typed a name into a new automation and the server's connection is replaced
- **THEN** the editor stays on show with the typed name while the new connection reads, and after it answers

#### Scenario: The link drops and comes back
- **WHEN** the server stays attached but has no connection for a moment, then reconnects
- **THEN** the editor stays on show with its unsaved fields throughout

### Requirement: Runs are unknown until read
A server's runs SHALL be unknown until a runs read on one of its connections has answered. A Run tab SHALL NOT judge its run removed while runs are unknown; once they are known, it SHALL close only as the rules for a removed run say.

#### Scenario: Definitions answer before runs
- **WHEN** a Run tab is open, the connection is replaced, and the new connection answers the automations read before the runs read
- **THEN** the Run tab stays open showing its run, and stays open once the runs read lists the run

#### Scenario: Runs cannot be read
- **WHEN** a Run tab is open and the server answers the automations read but refuses the runs read, before runs were ever read
- **THEN** the tab says the server's runs could not be read, with the reason and Try again, and does not close

#### Scenario: A run removed while disconnected
- **WHEN** a run was removed on another client while this device was reconnecting
- **THEN** its Run tab stays open until a runs read on the new connection answers, and closes when that read no longer lists the run
