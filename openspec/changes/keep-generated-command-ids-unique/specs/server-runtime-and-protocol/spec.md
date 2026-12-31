## MODIFIED Requirements

### Requirement: Connection-scoped concurrent command idempotency

Within a live connection's bounded retention window, each command SHALL execute at most once. Retries SHALL return the retained outcome under the requesting correlation ID without repeating delivery side effects. Reuse with different operation, payload, expected revision, or body SHALL be rejected. Workflow template, automation definition, macro, server settings, and shell profile mutations SHALL be evaluated independently on each connection.

Generated command IDs SHALL be unique and valid.

#### Scenario: Concurrent duplicate command

- **WHEN** requests sharing one command identity arrive before its handler completes
- **THEN** the handler executes once and each response names its requesting correlation identity

#### Scenario: Completed duplicate command

- **WHEN** a retained completed command is requested under another correlation identity
- **THEN** its retained outcome is returned under that correlation identity without executing the handler again

#### Scenario: Same-connection reuse changes the command contents

- **WHEN** a connection reuses a retained command ID with different contents
- **THEN** the request is rejected without changing committed state

#### Scenario: Independent connections reuse a command ID

- **WHEN** separate live connections, including connections of the same device, use the same command ID for separate workflow template, automation definition, macro, server settings, or shell profile mutations
- **THEN** each mutation is evaluated against the current state and revision and receives its own outcome

#### Scenario: A separate connection submits a stale save with a reused command ID

- **WHEN** one connection commits a workflow template save and a new connection of that client uses that command ID to save from the prior revision
- **THEN** the second connection receives a revision conflict naming the current revision and the committed state is preserved

#### Scenario: Successive saves with a near-limit client ID

- **WHEN** a client connects with a 127- or 128-character ID and submits two distinct saves in order without supplying command IDs, each at the current revision
- **THEN** the client sends distinct valid command IDs, both saves succeed, and a query returns both saved items

#### Scenario: Caller supplies command identity

- **WHEN** a caller supplies a command ID
- **THEN** the client sends that ID verbatim
