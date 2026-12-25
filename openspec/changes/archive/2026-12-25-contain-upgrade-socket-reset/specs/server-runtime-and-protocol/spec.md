## MODIFIED Requirements

### Requirement: Connection-scoped failure containment

A transport that disconnects while the server is publishing an event SHALL be closed and unsubscribed as one failed client connection. Its rejected send SHALL be contained by the connection lifecycle, SHALL NOT become an unhandled host rejection, and SHALL NOT terminate the server process, Desktop, another client, or the underlying PTY. A connection that breaks during a WebSocket upgrade on the server's listener, including while its credential is being checked, SHALL likewise end only that connection. Transport send failure SHALL close only the affected connection and produce bounded metadata-only diagnostics. Failure in files, Git, AI, recording, or one PTY SHALL NOT take down the connection runtime or unrelated sessions.

#### Scenario: Client disconnects mid-publish

- **WHEN** a client's transport disconnects while the server publishes an event
- **THEN** only that connection is closed and unsubscribed, and the server process, Desktop, other clients, and the PTY are unaffected

#### Scenario: Feature failure

- **WHEN** a files, Git, AI, recording, or single PTY operation fails
- **THEN** the connection runtime and unrelated sessions continue

#### Scenario: Client resets during a WebSocket upgrade

- **WHEN** a client starts a WebSocket upgrade and resets the TCP connection before the credential check finishes
- **THEN** however the check then settles, no protocol connection is opened for it, and the server keeps serving requests
