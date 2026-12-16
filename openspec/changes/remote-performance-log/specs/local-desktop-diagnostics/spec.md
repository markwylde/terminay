## MODIFIED Requirements

### Requirement: Performance Log window

The Desktop Help menu SHALL provide **Performance Log**, which opens or focuses a native auxiliary window in the same presentation family as Settings, Macros, and Recordings, bound to the profile of the window it was opened from. For the embedded Local profile the window SHALL present the startup phase timeline as a proportional breakdown whose phases can be expanded to their recorded sub-phases, the live process and event-loop samples, and a per-terminal table of CPU, memory, and disk that names sessions from the workspace state the window already holds. The window SHALL make the phase that dominated startup identifiable without reading a log file. Opening it SHALL NOT enable the opt-in performance-logging collector, and its content SHALL remain available while that collector is off.

#### Scenario: Opening from the Help menu

- **WHEN** the user chooses **Performance Log**
- **THEN** a native auxiliary window opens, or the existing one is focused
- **AND** the opt-in performance-logging collector is not enabled

#### Scenario: Identifying a slow launch

- **WHEN** a launch was dominated by one startup phase
- **THEN** that phase is identifiable from the window's proportional breakdown without opening a log file

#### Scenario: Heavy collector disabled

- **WHEN** performance logging is off in Settings
- **THEN** the Performance Log window still shows the startup timeline, live samples, and per-terminal usage

### Requirement: Performance Log snapshots stay a bounded main-owned projection

A Performance Log window bound to the embedded Local profile SHALL receive its content only as a bounded, structured snapshot computed in Desktop main and delivered over the established host action and event bridge. Desktop SHALL NOT give the window a Diagnostics file path, file handle, directory listing, log-reading capability, or general-purpose logging channel, and the window SHALL NOT read or write a diagnostic artifact. The snapshot SHALL contain only the startup timeline, lightweight samples, and per-terminal outcomes this specification permits, SHALL be size-bounded, and SHALL be refused for a window bound to a remote profile or presented by a browser host.

#### Scenario: Renderer capability boundary

- **WHEN** the Performance Log window requests its content
- **THEN** it receives a bounded structured snapshot and no file path, file handle, directory listing, or log-reading capability
- **AND** it cannot read or write a diagnostic artifact

#### Scenario: Remote profile or browser host

- **WHEN** a window bound to a remote profile, or a browser host, requests a Desktop performance snapshot
- **THEN** the request is refused
- **AND** Desktop's lightweight runtime sampling is not started for it

## ADDED Requirements

### Requirement: Performance Log for a remote server

When the Performance Log window is bound to a remote profile, or presented by a browser host, it SHALL show its own server's performance snapshot, read through that server's protocol connection, and SHALL NOT show a startup timeline or Desktop process samples. It SHALL measure when the window opens and again only when the user chooses **Refresh**, SHALL say how long ago the shown values were measured, and SHALL NOT request a measurement on a timer.

#### Scenario: Remote window opens the Performance Log

- **WHEN** the user opens **Performance Log** from a window bound to a remote server that offers the snapshot
- **THEN** the window shows a **This server** section with the server process's CPU, memory, and event-loop delay, and a **Terminals** table with a row for each of its terminals
- **AND** it shows no startup timeline

#### Scenario: Refresh measures again

- **WHEN** the user chooses **Refresh**
- **THEN** the server is measured again and the shown values and their age are replaced

#### Scenario: Server clock differs

- **WHEN** the server's clock differs from the window's
- **THEN** the age shown is timed from when the window received the measurement, so a fresh measurement reads as just measured

#### Scenario: No timer

- **WHEN** a remote Performance Log stays open without the user choosing **Refresh**
- **THEN** no further snapshot is requested

#### Scenario: Server without the snapshot

- **WHEN** the window's server did not negotiate the snapshot capability
- **THEN** the window says the server does not report performance

#### Scenario: First measurement fails

- **WHEN** the first snapshot request fails
- **THEN** the window says the server could not be measured and offers **Refresh**, and shows no values

#### Scenario: Refresh fails

- **WHEN** a **Refresh** fails after an earlier measurement succeeded
- **THEN** the earlier values stay on screen and the window says they could not be measured again and how old they are
