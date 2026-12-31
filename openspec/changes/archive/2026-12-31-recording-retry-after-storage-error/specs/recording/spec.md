## MODIFIED Requirements

### Requirement: Shared terminal tab recording state

The server SHALL publish the recording lifecycle for each terminal tab's exact session to every authorized view that presents the tab. The tab SHALL show active capture and offer **Stop recording** while the server records the session. When capture completes, the tab SHALL remove the indicator and offer **Start recording**. While a running terminal shows a recording failure, **Start recording** SHALL be available.

#### Scenario: Joining or reloading during capture
- **WHEN** a view connects or reloads during capture
- **THEN** the recorded terminal tab shows the recording indicator and offers **Stop recording**
- **AND** other sessions keep their own recording state

#### Scenario: Starting from another view
- **WHEN** a user starts a recording in one view
- **THEN** all open views of the terminal tab show active capture without reloading

#### Scenario: Stopping from another view
- **WHEN** a user stops capture from a second view of the terminal tab
- **THEN** the server ends the capture and every view of the tab shows the stopped state

#### Scenario: A recorded terminal first appears
- **WHEN** capture starts before a new terminal gets its tab
- **THEN** the tab shows active capture as soon as it appears

#### Scenario: Capture fails
- **WHEN** the recorder reports a capture failure
- **THEN** each view of the terminal tab shows a recording failure and removes the active capture indication
- **AND** each view of the running terminal offers an enabled **Start recording** action

#### Scenario: An explicit retry starts capture
- **WHEN** a user successfully retries recording in one view of a failed terminal
- **THEN** each open view of that terminal removes the failure indicator and shows active capture

### Requirement: Recording failure does not affect the PTY

Recording failure SHALL NOT interrupt the PTY. The server SHALL publish a visible error and SHALL stop claiming the session is being captured. The latest failure SHALL remain visible until another attempt publishes its result. After a failure, the running terminal SHALL begin capturing again only on an explicit **Start recording** that succeeds. That start SHALL open a new recording with a new recording ID.

#### Scenario: Writer fails mid-session
- **WHEN** the recording writer fails
- **THEN** the PTY continues, a visible error is published, and the session is no longer reported as being captured

#### Scenario: Storage recovers after a failed start
- **WHEN** storage becomes writable after recording creation fails for a running terminal
- **THEN** the failure remains visible and terminal output is not recorded

#### Scenario: Starting again after storage recovery
- **WHEN** the user chooses **Start recording** on the running terminal after storage becomes writable
- **THEN** the server creates a recording with a different ID and captures subsequent output

#### Scenario: An explicit retry fails
- **WHEN** the user chooses **Start recording** on the running terminal while storage is still blocked
- **THEN** the latest attempt's failure is visible and capture remains stopped
