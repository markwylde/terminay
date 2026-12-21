## ADDED Requirements

### Requirement: Local server connection milestones are recorded

For each connection the embedded Local server accepts from a window, Desktop SHALL record distinct stable events when it is accepted, when its client hello arrives, when the handshake is answered, and when it closes. Each SHALL carry only the window's numeric id, whether it is the window's own connection or an attached one, and the connection's sequence number. The accepted record SHALL also say whether it replaced a live connection. Recording SHALL NOT affect the connection.

#### Scenario: Window connects

- **WHEN** a Local window opens
- **THEN** its connection's accepted, hello and answered records are in the history in that order, and the accepted record says it replaced nothing

#### Scenario: Hello never arrives

- **WHEN** a window's hello never reaches the server
- **THEN** the history shows an accepted connection with no hello record

#### Scenario: Connection is replaced

- **WHEN** a window's connection is accepted while its previous one is live
- **THEN** the accepted record says it replaced a live connection, and the previous connection is recorded closed

#### Scenario: Connection closes while its hello is answered

- **WHEN** a connection closes before its handshake is answered
- **THEN** it is recorded closed and never recorded as answered

### Requirement: Window connection milestones are recorded

For each attempt a Desktop window makes on its own server connection, Desktop SHALL record distinct stable events when the transport opens, the handshake finishes, the workspace is ready, and the attempt fails. Each SHALL carry only the window's numeric id. They SHALL be rate limited apart from lifecycle events. An attached connection SHALL NOT produce them.

#### Scenario: Window becomes ready

- **WHEN** a window's workspace becomes ready
- **THEN** its transport, handshake and workspace-ready records are in the history in that order

#### Scenario: Attempt fails

- **WHEN** a window's connection attempt fails or times out
- **THEN** a failed-attempt record follows the last milestone the attempt reached, without the error's text

#### Scenario: Renderer floods milestones

- **WHEN** a renderer reports milestones without pause
- **THEN** the excess is suppressed and lifecycle events are still recorded

#### Scenario: Attached server fails

- **WHEN** a server attached beside the window's own fails to connect
- **THEN** no window connection milestone is recorded for it

## MODIFIED Requirements

### Requirement: Diagnostic ownership stays in Desktop main

Terminay Desktop main SHALL own diagnostic collection, storage, retention, and reveal/clear actions. Filesystem writes and Electron process inspection SHALL NOT move into a renderer or the server-bundled workspace UI. Each Desktop renderer SHALL be treated as an untrusted diagnostic source: main observes bounded Electron lifecycle and console events for a known `WebContents`, and a renderer SHALL NOT receive a general-purpose logging IPC method, file path, file handle, or permission to read existing diagnostics. A renderer SHALL report diagnostics to main only through closed values that main validates, from the top-level document bound to that window: whether a connected server has diagnostics on, and which connection milestone its window reached. Main SHALL refuse any other value and SHALL record nothing else the renderer supplies.

#### Scenario: Renderer requests diagnostic authority

- **WHEN** renderer code attempts to write, name, or read a diagnostic artifact
- **THEN** no such capability exists and the write is refused
- **AND** the only renderer-derived evidence is what main observes from bounded Electron lifecycle and console events for a known `WebContents`, and the closed values it validates

#### Scenario: Bootstrap and recovery evidence

- **WHEN** canonical renderer bootstrap or terminal-recovery observations report release evidence
- **THEN** they use one bounded, observation-only renderer callback with no privileged preload or IPC diagnostics channel
- **AND** absence or failure of that callback does not alter startup, workspace reconciliation, or recovery

#### Scenario: Renderer reports something other than a milestone

- **WHEN** a renderer reports a value outside the closed milestone set, or a document other than the window's bound top-level document reports one
- **THEN** nothing is recorded and Desktop keeps running
