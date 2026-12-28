## MODIFIED Requirements

### Requirement: A dropped server stays the one Settings shows
While the server Settings shows is attached but has no connection, Settings SHALL keep showing that server, with its state, and SHALL NOT move to another one. It SHALL NOT send a settings read or change meant for that server to any other server, and SHALL NOT offer to reset it. A server SHALL NOT be written settings that were not read from it. This device's settings SHALL stay editable.

#### Scenario: The shown server drops
- **WHEN** the server shown in Settings loses its connection while another server is connected
- **THEN** Settings still shows the first server, and shows its settings again when it returns, even if the active tab has moved meanwhile

#### Scenario: Nothing reaches another server
- **WHEN** the server shown in Settings has no connection
- **THEN** no reset is offered for it, and no settings read or change is sent to another server

#### Scenario: The active tab moves to a server that is away
- **WHEN** Settings shows a connected server and the active tab moves to one with no connection
- **THEN** Settings stays on the connected server

#### Scenario: A change before the returned server is read
- **WHEN** the server returns and the user changes one of its settings before they have been read
- **THEN** nothing is written to it

#### Scenario: This device while the server is away
- **WHEN** the user changes or resets a setting of this device while that server is out of reach
- **THEN** the change is saved on this device, the page shows it, and nothing is sent to any server

#### Scenario: The server returns
- **WHEN** the dropped server Settings shows is connected again
- **THEN** its reset is offered again and is sent to that server
