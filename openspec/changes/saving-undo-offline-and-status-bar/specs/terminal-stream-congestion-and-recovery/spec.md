## ADDED Requirements

### Requirement: A lost connection is said in a strip over the last line
While a session reconnects on its own, the workspace SHALL say so in one strip along its bottom edge, over the terminals' last line. The strip SHALL say since when the connection was lost and that it is reconnecting, SHALL add the latest attempt's error, and SHALL offer Try now. Nothing SHALL be dimmed or resized, the output SHALL stay readable, and no press SHALL reach the workspace. The strip SHALL go by itself when the connection is back.

#### Scenario: The connection drops
- **WHEN** the connection of a window on the Local server drops at 12:04
- **THEN** a strip over the last line reads "Offline since 12:04. Reconnecting." and offers Try now, and the terminal keeps its size with its output readable

#### Scenario: The connection comes back
- **WHEN** the connection is back
- **THEN** the strip goes without anyone closing it and the terminal takes input again

#### Scenario: An attempt fails
- **WHEN** an attempt to reconnect fails
- **THEN** the strip stays and adds that attempt's error after "Reconnecting."

#### Scenario: A window on a remote server
- **WHEN** a Desktop window on a remote server loses its connection
- **THEN** it shows its recovery panel with Retry connection and the other servers, and no strip
