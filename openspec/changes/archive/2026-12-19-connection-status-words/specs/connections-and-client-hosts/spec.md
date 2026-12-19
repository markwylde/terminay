## MODIFIED Requirements

### Requirement: Header server control presentation

The header SHALL display a connections control naming the active tab's server label rather than the transport, followed by a chevron that opens the connection menu. The control SHALL NOT carry an exposure icon or a connection-count pill; exposure state and active connections are shown by the workspace status bar and started or stopped from the connection menu. The control's accessible name and tooltip SHALL name the server, say **exposed** while its remote access runs and, for the Desktop Local server only, **not exposed** while it does not, as the workspace status bar does, and state how many remote connections are active and, while the control shows a warning badge, that warning's title. They SHALL NOT call a server that is not exposed **Offline**. The header SHALL report that server's profile label and status, including Local failure or offline state, and SHALL never show a transport name or the opaque session-id hostname. Browser sessions SHALL use the saved connection title, falling back to the pairing `hostName`.

#### Scenario: Exposure icon reflects state

- **WHEN** the active tab's server is exposed
- **THEN** the header control shows the server label and chevron with no exposure icon, and the workspace status bar dot reflects the exposure state

#### Scenario: Connection pill hidden at zero

- **WHEN** the active tab's server has any number of active remote connections, including zero
- **THEN** the header control shows no count pill, and the workspace status bar carries the connection count

#### Scenario: Accessible name carries the state

- **WHEN** the active tab's server is the connected Local server and it is not exposed
- **THEN** the header control's accessible name names Local and states that it is not exposed, and does not say Offline

#### Scenario: Accessible name names the warning

- **WHEN** the header control shows a warning badge
- **THEN** its accessible name includes the title of the warning the connection menu shows

#### Scenario: Accessible name for another server

- **WHEN** the active tab's server is not the Desktop Local server and its remote access is stopped
- **THEN** the header control's accessible name names the server and calls it neither exposed nor not exposed

#### Scenario: Label never shows the session hostname

- **WHEN** a browser session is connected to a remote server
- **THEN** the header shows the saved connection title, or the pairing `hostName`, and never the opaque session-id hostname

### Requirement: Connection diagnostics in the menu

The connection menu SHALL provide diagnostics that distinguish server offline, relay unavailable, WebRTC route failure, missing device identity, revoked device, invalid contract, and failed switch actions. A failed switch action SHALL keep the selector visible and show the host-provided failure reason rather than logging only to the native terminal. The primary exposure control SHALL represent server-owned WebRTC availability; an unavailable route SHALL remain visible for diagnosis, link to its configuration or build requirement, and have its start action disabled. The header control SHALL show a warning badge only while remote access is stopped and has a configuration issue or an error, and the menu SHALL then show the same mark beside a titled warning, **Remote access unavailable**, followed by the reason in words. An error reported while remote access runs SHALL be shown in the menu without a badge. A connection that lacks features SHALL name them in plain words, and SHALL NOT show an internal capability id.

#### Scenario: Failed switch is visible in the UI

- **WHEN** switching to another connection fails
- **THEN** the selector stays visible and shows the host-provided failure reason

#### Scenario: Unavailable route stays diagnosable

- **WHEN** the WebRTC route is unavailable
- **THEN** the control remains visible with a disabled start action and a link to its configuration or build requirement

#### Scenario: Warning badge is explained

- **WHEN** remote access reports that it cannot run in this build and the user opens the connection menu
- **THEN** the menu shows the warning mark with the title **Remote access unavailable** and the reason, and the reason is not printed a second time

#### Scenario: Configuration issue is explained

- **WHEN** remote access reports a configuration issue and the user opens the connection menu
- **THEN** the menu shows the warning titled **Remote access unavailable** with that issue as its reason

#### Scenario: No warning while healthy

- **WHEN** remote access has neither a configuration issue nor an error
- **THEN** the header control shows no warning badge and the menu shows no warning

#### Scenario: Error while exposed

- **WHEN** remote access is running and reports an error
- **THEN** the header control shows no warning badge and the menu shows the error in words

#### Scenario: Missing features in plain words

- **WHEN** the connected server lacks the server desktop feature
- **THEN** the menu says **Server desktop is unavailable** and shows no capability id such as `server-desktop.v1`

#### Scenario: Several missing features

- **WHEN** the connected server lacks three named features, or features the client has no name for
- **THEN** the menu names the first and counts the rest, such as **Server desktop and 2 other features are unavailable**, and an unnamed feature is counted, never shown by its id
