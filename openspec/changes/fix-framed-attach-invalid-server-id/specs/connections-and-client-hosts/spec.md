## MODIFIED Requirements

### Requirement: Web connection host scope

`app.terminay.com` SHALL have no Local server option and SHALL never claim browser filesystem or PTY authority. Its disconnected state SHALL be a connection picker: a saved-profile list with **Add new connection**, which opens a dedicated page to scan a pairing QR or paste a pairing URL, plus rename, open, and forget actions. Selecting a profile SHALL frame it as the primary connection in the current PWA view, and an explicit action MAY open a first-party session tab. The manager SHALL also open attached connections on behalf of the framed primary, handing back one opaque byte endpoint per attached server, and an attached server SHALL deliver no bundle. The PWA SHALL contain connection-profile management, the framed session host, the origin-keyed credential vault, and attached-transport ownership, SHALL NOT run the workspace, and SHALL show at most one framed session at a time. The manager SHALL answer every attach request it accepts, and when it cannot commit an attach after opening the transport it SHALL close that transport, release its connection record, and answer with an `attach-failed` error.

#### Scenario: Web host offers no Local option

- **WHEN** a browser user opens the connection manager
- **THEN** the same add, manage, and switch journey is available with no Local option

#### Scenario: One framed session at a time

- **WHEN** the user opens another saved profile
- **THEN** it replaces the currently framed session as the primary connection

#### Scenario: Manager opens an attached transport

- **WHEN** the framed primary asks to attach a saved server
- **THEN** the manager opens that server's transport with its vaulted credential and returns an opaque byte endpoint, and that server delivers no bundle

#### Scenario: Manager refuses an attach with an invalid server id

- **WHEN** the framed primary asks to attach a saved server and the manager opens a transport whose server id fails the framed identifier grammar
- **THEN** the manager closes that transport, releases its connection record, and answers the attach request with an `attach-failed` error

#### Scenario: A refused attach raises no unhandled rejection

- **WHEN** the manager cannot commit an attach after opening its transport
- **THEN** the framed workspace receives a typed error and no unhandled rejection is raised in the manager
