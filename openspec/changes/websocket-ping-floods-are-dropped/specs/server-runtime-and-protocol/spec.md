## ADDED Requirements

### Requirement: WebSocket pings cannot exhaust server memory

Every WebSocket the server accepts or opens SHALL bound the automatic pong replies it holds that are not yet written to the connection, at no more than 60 per connection. A peer whose pings would take that count past the bound SHALL be disconnected, and the server SHALL NOT queue further replies for it. The bound SHALL apply before authentication, including on the direct signaling endpoint. Disconnecting that peer SHALL NOT affect the server process, other connections, or any PTY.

#### Scenario: A peer floods pings and never reads the pongs

- **WHEN** a peer connected to the direct signaling endpoint stops reading and keeps sending pings
- **THEN** the server disconnects that peer instead of queuing a pong for every ping

#### Scenario: A peer that reads its replies stays connected

- **WHEN** a peer sends pings in batches no larger than the bound and reads each pong as it arrives
- **THEN** the server keeps the connection open and answers every ping
