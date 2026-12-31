## ADDED Requirements

### Requirement: Browser workspace reconnect feedback

The browser workspace SHALL keep the connection heading, progress and busy state aligned. Retry and failure changes SHALL be announced politely. The panel SHALL describe the next action and keep the latest error in a selectable **Technical details** disclosure outside the announcement.

#### Scenario: Initial connection

- **WHEN** the browser first attempts to open the workspace and has no previous error
- **THEN** the panel shows “Connecting to Terminay…” and decorative loading dots, and reports busy

#### Scenario: Automatic retry after a failed attempt

- **WHEN** a browser workspace connection attempt fails and another is scheduled or in progress
- **THEN** the panel shows “Trying to reconnect” and decorative loading dots, reports busy, and offers **Retry now**
- **AND** the separate polite announcement is available during retry and the previous error is available in an initially collapsed **Technical details** disclosure

#### Scenario: Manual retry and diagnostics

- **WHEN** the user selects **Retry now** while an automatic retry is scheduled or after automatic recovery stops
- **THEN** an attempt starts immediately, the panel presents the retry state, and the polite announcement says the retry is running
- **AND** while the connection panel is present, retry transitions preserve focus on its controls and whether **Technical details** is open

#### Scenario: Recovery succeeds

- **WHEN** the browser workspace reconnects successfully
- **THEN** the workspace replaces the connection panel and its previous error

#### Scenario: Automatic recovery stops

- **WHEN** the browser workspace can no longer retry automatically
- **THEN** the panel reports “Connection unavailable”, provides plain-language recovery guidance, and reports idle without loading dots
- **AND** the user can inspect the error and select **Retry now**

#### Scenario: Connection requires an update

- **WHEN** the browser workspace finds an incompatible server
- **THEN** the idle panel identifies what needs updating and tells the user to update it before reconnecting

#### Scenario: Technical details and layout

- **WHEN** the connection panel is shown at any viewport width
- **THEN** text can wrap throughout the available pane, and recovery and disclosure controls are reachable
- **AND** the raw error appears only when **Technical details** is expanded
