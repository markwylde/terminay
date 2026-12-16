## ADDED Requirements

### Requirement: Closing a WebSocket transport always closes its socket

Closing or failing a WebSocket byte transport SHALL start closing the underlying socket with a code and reason the WebSocket API in use accepts, so the far end observes the close. A client transport SHALL close with 4002 for a protocol error, 4008 for a refused credential, 4013 for an unavailable stream, and 1000 for any other reason. The close reason SHALL be at most 123 UTF-8 bytes. A transport SHALL NOT report itself closed or failed without having started closing its socket.

#### Scenario: The client closes after a protocol error

- **WHEN** a browser client's transport receives a frame it cannot accept and closes as a protocol error
- **THEN** the server receives a close with code 4002

#### Scenario: A send fails in a browser client

- **WHEN** a send on a browser client's transport fails and the transport fails as unavailable
- **THEN** the server receives a close with code 4013

#### Scenario: The client closes for a refused credential

- **WHEN** a browser client's transport closes because its credential was refused
- **THEN** the server receives a close with code 4008

#### Scenario: The client closes normally

- **WHEN** a browser client's transport closes for a normal reason
- **THEN** the server receives a close with code 1000

#### Scenario: The close reason is long

- **WHEN** a client or server transport closes with a reason longer than 123 UTF-8 bytes
- **THEN** the far end receives the close with that reason cut to at most 123 bytes without splitting a character
