## ADDED Requirements

### Requirement: Bot relay cancellation releases its request slot

When its MCP session cancels an outstanding request, the bot relay SHALL release that request's reservation on the originating adapter connection even without a response. The per-connection request limit and duplicate-ID check SHALL continue to apply to live requests.

#### Scenario: An adapter cancels an outstanding call

- **WHEN** an adapter cancels an outstanding call on its Terminay MCP session and the session sends no reply for that call
- **THEN** the relay makes one request slot available on that connection and keeps the reservations for its other live requests

#### Scenario: Other calls stay live after cancellation

- **WHEN** an adapter submits a duplicate ID for a call that remains live after a cancellation
- **THEN** the relay refuses the duplicate

#### Scenario: A notification does not cancel a live call

- **WHEN** a notification is malformed or names no outstanding call on its adapter connection
- **THEN** the relay retains the reservations for all live calls
