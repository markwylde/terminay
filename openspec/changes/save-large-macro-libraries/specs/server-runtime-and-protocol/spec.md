## ADDED Requirements

### Requirement: Large JSON command results travel in the frame body

For a client advertising `command.result-body`, a successful JSON command result above the header limit SHALL travel as canonical UTF-8 JSON in the frame body. The server SHALL set `resultInBody: true` and a matching `bodyLength` and omit the inline `result`. The body and frame limits SHALL apply. Both ends SHALL validate this framing.

#### Scenario: A committed result exceeds the header limit

- **WHEN** an opted-in client receives an oversized JSON command result within the body and frame limits
- **THEN** the client returns the same result and revision as it would from a header result

#### Scenario: A client does not opt in

- **WHEN** a client without the capability requests a command whose result exceeds the header limit
- **THEN** it receives a structured resource error and the connection stays open

#### Scenario: Invalid command result body metadata

- **WHEN** a command result carries an undeclared body, an incorrect body length, or a body marker alongside an inline result or an error
- **THEN** it is rejected as malformed

#### Scenario: A command result fits the header

- **WHEN** a successful command result fits the header
- **THEN** the result travels inline with no body

#### Scenario: The command result exceeds the frame budgets

- **WHEN** a result cannot fit within both the body and total frame limits
- **THEN** the server returns a structured resource error and keeps the connection open

#### Scenario: Invalid body data

- **WHEN** a declared result body is not canonical UTF-8 JSON
- **THEN** the client rejects the result as invalid

### Requirement: Oversized subscription events signal resynchronization

If a visible non-terminal event would exceed the frame limits, the server SHALL deliver an `event_resync` marker for that subscription and event watermark to a client that advertises `events.resync`. This SHALL apply to live and replayed events. The marker SHALL carry no snapshot and later events SHALL remain deliverable.

#### Scenario: An event exceeds the connection's frame limits

- **WHEN** an authorized live or replayed subscription event exceeds a frame limit
- **THEN** the subscriber receives a snapshot-free resync marker with that event's revision and cursor and can receive the next event
