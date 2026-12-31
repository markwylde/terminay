## MODIFIED Requirements

### Requirement: Window badges on terminal and project tabs

A terminal tab and its terminal row in the project sidebar's Tabs list SHALL show the same window badge while that terminal has at least one window, with a count when there is more than one. A project tab SHALL show the badge while any of its terminals has a window, with the project's total when there is more than one. When a window is created in a terminal the client is not showing, that terminal's badges and its project's badge SHALL pulse until the user shows that terminal. The workspace status bar SHALL NOT list or control windows.

#### Scenario: Window arrives in a background terminal

- **WHEN** an agent opens a window in Terminal 1 while the user is viewing a terminal in another project
- **THEN** Terminal 1's tab badge and its project's tab badge pulse

#### Scenario: Returning to the terminal

- **WHEN** the user shows Terminal 1
- **THEN** the badges stop pulsing and remain while the window exists

#### Scenario: Last window closed

- **WHEN** a terminal's last window closes
- **THEN** its tab and sidebar row badges disappear, and its project's badge disappears if no other terminal in the project has a window

#### Scenario: Identifying the owner in the project sidebar

- **WHEN** the project sidebar's Tabs list shows two terminal rows and only one terminal owns app windows
- **THEN** only the owning row shows the window badge, with the total when that terminal owns more than one window
- **AND** when a window arrives while another terminal is shown, the owning row's badge pulses until its terminal is shown
