## ADDED Requirements

### Requirement: Shared terminal tab recording state

The server SHALL publish the recording lifecycle for each terminal tab's exact session to every authorized view that presents the tab. The tab SHALL show active capture and offer **Stop recording** while the server records the session. When capture completes, the tab SHALL remove the indicator and offer **Start recording**.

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
