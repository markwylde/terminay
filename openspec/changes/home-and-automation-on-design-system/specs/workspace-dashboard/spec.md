## ADDED Requirements

### Requirement: Home screens are built from shared parts in cards
The Home overview, the Tabs dashboard, the Workflows section, Home's empty state and Home's notices SHALL be built from the shared parts. Each group SHALL have its name above a card that holds its rows, and no label, help or empty message SHALL sit on the bare page. Where a screen is a grid of tiles or a board of columns, it SHALL stay one, with each tile or column drawn as a card. A filter SHALL be the shared search as the first row of the card above what it filters. Marks, icons, dials, swatches and status indicators SHALL be kept. The screens SHALL be dark whatever the system's colour setting. Closing a Home tab with unsaved edits SHALL ask through the shared confirmation, naming the tab.

#### Scenario: The overview on a wide Home
- **WHEN** a user opens Home 1280px wide
- **THEN** the widgets are tiles in a grid, each a card with its name and icon above its content

#### Scenario: The Tabs list
- **WHEN** a user opens Tabs in the List view with two projects
- **THEN** each project is a named card holding one row for each of its panels, with the panel's status indicator, icon and title

#### Scenario: A filter that matches nothing
- **WHEN** a user types a filter that matches nothing in Tabs
- **THEN** a card says nothing matches and offers to clear the filter

#### Scenario: Closing an unsaved tab
- **WHEN** a user closes a Home tab titled "New automation" that has unsaved edits
- **THEN** the workspace asks "Discard unsaved edits to “New automation”?" and the tab stays open with what was typed unless the user confirms

## MODIFIED Requirements

### Requirement: Board grouping by project

While the Board view is selected the dashboard SHALL offer a "Group by project" control in the dashboard's first card, under its filter and summary, reachable by keyboard and stating whether grouping is on. The control SHALL NOT be offered in the List or Projects view. With grouping on, the Board SHALL keep its columns in the same order as the ungrouped Board — Idle, Working, Needs you, Done, and Untracked — and SHALL band them into one lane per project, in the window's tab order, each lane naming its project and, when more than one connection is attached, the server that owns it. The Untracked column's collapsed state SHALL apply to it in every lane. A lane SHALL hold exactly the cards the ungrouped Board presents for that project, each under the column the ungrouped Board places it in: grouping SHALL NEVER add, remove, or re-classify a card. Two projects on different servers SHALL NEVER share a lane. A project with nothing in any column MAY be given no lane. Activating a lane's heading SHALL activate that project.

Whether the Board is grouped SHALL be per-device presentation state, SHALL NEVER be written to server-owned workspace state, and SHALL be remembered across reconnects. That memory SHALL be a hint: when it cannot be read, or when device storage is unavailable, the Board SHALL be ungrouped and SHALL report no error.

#### Scenario: Grouping the Board
- **WHEN** a user on the Board view turns on "Group by project" in a workspace with agents in two projects
- **THEN** the Board shows one lane per project, each holding that project's cards under the Idle, Working, Needs you, Done, and Untracked columns, in that order

#### Scenario: Grouping changes no card
- **WHEN** the Board is switched between grouped and ungrouped
- **THEN** the same cards are presented in both, each under the same column, and the columns keep the same order

#### Scenario: Control is absent off the Board
- **WHEN** the List or Projects view is selected
- **THEN** no "Group by project" control is offered

#### Scenario: Activating a lane heading
- **WHEN** a user activates a lane's project heading
- **THEN** that project is selected and Home is left

#### Scenario: Grouping is remembered on this device
- **WHEN** a device that last grouped the Board reopens the dashboard on the Board view
- **THEN** the Board is grouped by project

#### Scenario: Unreadable grouping preference
- **WHEN** the remembered grouping cannot be read
- **THEN** the Board is ungrouped and no error is reported
