## MODIFIED Requirements

### Requirement: Performance Log window

The Desktop Help menu SHALL provide **Performance log**, which opens or focuses a native auxiliary window in the same presentation family as Settings, Macros, and Recordings, bound to the profile of the window it was opened from. For the embedded Local profile the window SHALL present the startup phase timeline as a proportional breakdown whose phases can be expanded to their recorded sub-phases, the live process and event-loop samples, and a per-terminal table of CPU, memory, and disk that names sessions from the workspace state the window already holds. The window SHALL make the phase that dominated startup identifiable without reading a log file. Opening it SHALL NOT enable the opt-in performance-logging collector, and its content SHALL remain available while that collector is off.

#### Scenario: Opening from the Help menu

- **WHEN** the user chooses **Performance log**
- **THEN** a native auxiliary window opens, or the existing one is focused
- **AND** the opt-in performance-logging collector is not enabled

#### Scenario: Identifying a slow launch

- **WHEN** a launch was dominated by one startup phase
- **THEN** that phase is identifiable from the window's proportional breakdown without opening a log file

#### Scenario: Heavy collector disabled

- **WHEN** performance logging is off in Settings
- **THEN** the Performance log window still shows the startup timeline, live samples, and per-terminal usage

### Requirement: Access and lifecycle controls

The Desktop Help menu SHALL provide **Performance log**, which opens or focuses the Performance log window. It SHALL be presented as unavailable when no local workspace window exists to host it, and the remaining Help items SHALL stay usable in that state. The same menu SHALL provide **Reveal diagnostics folder**, which opens the platform file manager at the canonical directory and remains available when no workspace or server connection is healthy. The same menu SHALL provide **Clear diagnostics…** with confirmation; clearing SHALL remove closed managed logs, crash artifacts, and performance traces, rotate the current application log, and record only that a clear occurred, without deleting an unrecognized file or requiring a renderer filesystem capability. Diagnostics SHALL be readable after a crash by opening the folder directly or by relaunching Terminay and using the Help menu, and SHALL NOT require a support account, network connection, or developer mode.

#### Scenario: No healthy renderer or server

- **WHEN** no workspace renderer or Local server connection is healthy
- **THEN** **Reveal diagnostics folder** and confirmed clearing still work
- **AND** **Performance log** is presented as unavailable rather than opening a window that cannot load

#### Scenario: Clearing diagnostics

- **WHEN** the user confirms **Clear diagnostics…**
- **THEN** closed managed logs, crash artifacts, and performance traces are removed and the current application log is rotated
- **AND** only the fact that a clear occurred is recorded, and unrecognized files are not deleted

#### Scenario: Access after a crash

- **WHEN** a user investigates after a crash
- **THEN** diagnostics are readable by opening the folder directly or relaunching Terminay and using the Help menu
- **AND** no support account, network connection, or developer mode is required
