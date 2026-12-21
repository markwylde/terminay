## ADDED Requirements

### Requirement: A failed connection attempt is retried on a fresh endpoint

Every connection attempt of a window SHALL end by a deadline. An attempt that fails, or gets no answer in time, SHALL show its error, and SHALL offer Retry unless the failure needs another action such as pairing again or updating. Unless only a person can resolve the failure, a further attempt SHALL be scheduled with bounded backoff. Each further attempt of a Desktop window SHALL ask for a fresh byte endpoint and SHALL NOT reuse the one whose attempt failed.

#### Scenario: Server never answers the first hello

- **WHEN** a Local window's first connection attempt gets no answer before its deadline
- **THEN** the window shows the error and Retry
- **AND** the next automatic attempt uses a fresh endpoint and connects

#### Scenario: Repeated failures

- **WHEN** several attempts of a Desktop window fail in a row
- **THEN** each further attempt asks for a fresh endpoint

#### Scenario: Failure only a person can resolve

- **WHEN** an attempt fails because the device must be paired again
- **THEN** no further attempt is scheduled and the window offers that action

## MODIFIED Requirements

### Requirement: Bounded host bridge surface

The bridge surface SHALL be limited to semantic window and view focus, route presentation and close, menu commands, clipboard write, approved file selection, credential-free HTTP and HTTPS external links, host-issued saved-file tokens for revealing, opening and releasing a file the renderer just saved, update status, notifications, a versioned `connections` capability, naming one of a closed set of connection milestones, and explicitly declared OS integration. The `connections` capability SHALL list connection profiles with status, open a connection and return an opaque byte endpoint, close a connection, and let the renderer subscribe to connection status, and SHALL expose no credential, signaling state, or raw transport handle. The bridge SHALL never expose `BrowserWindow`, arbitrary paths, raw transport handles, generic IPC, or server application commands. Server-bundled renderers SHALL receive a `TerminayClient` byte endpoint per connection and a capability provider rather than Electron APIs. Its bridge SHALL contain no terminal data, pairing secrets, device keys, arbitrary filesystem paths, or generic Electron IPC.

#### Scenario: Bridge exposes no Electron internals

- **WHEN** a server-bundled renderer inspects its injected context
- **THEN** it finds byte endpoints and a capability provider, and no `BrowserWindow`, raw transport handle, generic IPC, or arbitrary path

#### Scenario: Malicious bundle gains nothing

- **WHEN** a malicious or compromised server bundle exercises the host bridge
- **THEN** it cannot obtain Electron Node access or another session origin's credentials

#### Scenario: Opening a connection through the capability

- **WHEN** the renderer asks the `connections` capability to open a remembered profile
- **THEN** it receives an opaque byte endpoint and no credential, signaling state, or raw transport handle

#### Scenario: Naming a connection milestone

- **WHEN** a renderer names a connection milestone
- **THEN** the host accepts only a value from the closed set, returns nothing, and exposes no diagnostic data
