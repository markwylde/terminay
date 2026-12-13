## ADDED Requirements

### Requirement: Refused client hellos are answered and closed

The server SHALL answer every client hello that passes frame validation, and SHALL close the connection after refusing one. An authenticated hello whose protocol range does not overlap the server's SHALL receive `incompatible_version`; one whose range is inverted SHALL receive a `validation` error. Authentication SHALL be decided first. A refused connection SHALL open no session, dispatch nothing, and be reported closed once.

#### Scenario: Client protocol range does not overlap the server's

- **WHEN** an authenticated client sends a hello whose protocol range is entirely older or entirely newer than the server's
- **THEN** the server replies with `incompatible_version` stating its supported range, the requested range and an `incompatible` error, sends nothing further, and closes the connection

#### Scenario: Client protocol range is inverted

- **WHEN** an authenticated client sends a hello whose protocol minimum is above its maximum
- **THEN** the server replies with a `validation` error, sends nothing further, and closes the connection

#### Scenario: Unauthenticated client with an incompatible range

- **WHEN** a client that fails authentication sends a hello whose protocol range does not overlap the server's
- **THEN** the server replies only with `unauthorized`, never `incompatible_version`, and closes the connection

#### Scenario: Nothing runs behind a refused hello

- **WHEN** a client pipelines a query behind a hello the server refuses
- **THEN** no connection-opened observer is told about it, no operation is dispatched, the connection is reported closed once, and its slot in the server's connection limit is released

#### Scenario: Peer leaves before the refusal is written

- **WHEN** the transport fails while the server is writing the refusal
- **THEN** the connection still closes and ends without an error
