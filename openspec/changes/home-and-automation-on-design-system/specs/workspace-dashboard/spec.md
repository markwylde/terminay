## ADDED Requirements

### Requirement: Home screens are built from shared parts in cards
The Home overview, the Tabs dashboard, the Workflows section, Home's empty state and Home's notices SHALL be built from the shared parts. Each group SHALL be a card that holds its rows, named above the card or by its first row, and no label, help or empty message SHALL sit on the bare page. The screens SHALL be dark whatever the system's colour setting.

#### Scenario: The overview on a wide Home
- **WHEN** a user opens Home 1280px wide
- **THEN** the widgets are tiles in a grid, each a card with its name and icon above its content

#### Scenario: The Tabs list
- **WHEN** a user opens Tabs in the List view with two projects
- **THEN** each project is a card whose first row is the project, with its colour and counts, followed by one row for each of its panels, with the panel's status indicator, icon and title
- **AND** the project's name appears once

#### Scenario: A filter that matches nothing
- **WHEN** a user types a filter that matches nothing in Tabs
- **THEN** a card says nothing matches and offers to clear the filter

### Requirement: Home's grids stay grids and keep their marks
Where a Home screen is a grid of tiles or a board of columns, it SHALL stay one, with each tile or column drawn as a card. Marks, icons, dials, swatches and status indicators SHALL be kept. A filter SHALL be the shared search as the first row of the card above what it filters.

#### Scenario: The Board
- **WHEN** a user opens Tabs in the Board view
- **THEN** Idle, Working, Needs you, Done and Untracked are columns side by side, each a card with its name above its cards

### Requirement: Closing a Home tab with unsaved edits asks through the shared confirmation
Closing a Home tab with unsaved edits SHALL ask through the shared confirmation, naming the tab. Cancel SHALL keep the tab open with what was typed.

#### Scenario: Closing an unsaved tab
- **WHEN** a user closes a Home tab titled "New automation" that has unsaved edits
- **THEN** the workspace asks "Discard unsaved edits to “New automation”?" and the tab stays open with what was typed unless the user confirms
