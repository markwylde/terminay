## ADDED Requirements

### Requirement: Home sidebar toggle

While Home is selected on a workspace wider than the compact breakpoint, the toggle at the project bar's leading end SHALL be named "Toggle Home sidebar" to assistive technology and in its tooltip. It SHALL be exposed as pressed while the Home sidebar is shown and as not pressed while it is hidden, whichever route showed or hid the sidebar, and its icon SHALL look different in the two states and stay legible on the bar whatever the system's light or dark setting. Its name SHALL stay the same in both states. A compact workspace SHALL draw no Home sidebar toggle.

#### Scenario: Sidebar shown

- **WHEN** Home is selected and its sidebar is shown
- **THEN** the leading toggle is a pressed button whose accessible name and tooltip are "Toggle Home sidebar"

#### Scenario: Sidebar hidden

- **WHEN** a user presses the toggle while the Home sidebar is shown
- **THEN** the sidebar is hidden, and the toggle keeps its name and is no longer pressed

#### Scenario: Shown by the command

- **WHEN** the Home sidebar is hidden and the sidebar command shows it
- **THEN** the toggle is pressed

#### Scenario: Drawer dismissed

- **WHEN** the Home sidebar is presented as a navigation drawer and Escape closes it
- **THEN** the toggle is not pressed

#### Scenario: Leaving Home

- **WHEN** a user goes from Home to a project
- **THEN** the leading toggle is the project's "Toggle folders"

#### Scenario: Light system setting

- **WHEN** the system is set to light and the Home sidebar is shown
- **THEN** the toggle's icon is light on the bar's dark background

#### Scenario: Compact workspace

- **WHEN** Home is selected on a compact workspace
- **THEN** the bar has no Home sidebar toggle
