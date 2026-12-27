## MODIFIED Requirements

### Requirement: Panel order is canonical

Dropping the tab of a canonical terminal, file, or folder panel at a new position SHALL commit that panel order to canonical workspace state in both desktop and web clients, and a later workspace refresh or reconnect SHALL preserve the dropped order. The committed order SHALL be that of the folder's canonical panels: a device-local tab open beside them SHALL NOT stop it being committed, and has no place in it.

#### Scenario: Reordering panels
- **WHEN** a panel tab is dropped at a new position and the workspace later refreshes or reconnects
- **THEN** the dropped order is preserved

#### Scenario: Reordering terminals beside a device-local tab
- **WHEN** a terminal tab is dropped before another while a device-local file tab is open in the same folder
- **THEN** the Folders list shows the dropped order
- **AND** after a reload the terminal tabs are in the dropped order

#### Scenario: Moving only a device-local tab
- **WHEN** a device-local tab is dropped at a new position and the canonical panels keep their order
- **THEN** no panel order is committed
