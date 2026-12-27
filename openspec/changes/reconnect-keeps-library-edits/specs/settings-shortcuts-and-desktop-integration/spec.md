## ADDED Requirements

### Requirement: A dropped server stays the one Settings shows
While the server Settings shows is attached but out of reach, Settings SHALL keep showing that server, with its state, and SHALL NOT move to another one.

#### Scenario: The shown server drops
- **WHEN** the server shown in Settings loses its connection while another server is connected
- **THEN** Settings still shows the first server, and shows its settings again when it returns, even if the active tab has moved meanwhile
