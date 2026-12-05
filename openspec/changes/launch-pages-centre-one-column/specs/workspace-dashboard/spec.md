## MODIFIED Requirements

### Requirement: Home with no tabs open

When every Home tab is closed, Home SHALL show an empty state that names the six sections and opens the one a user activates. Home SHALL remain the selected view, and the Home sidebar SHALL remain available. The empty state SHALL be a launch page headed Home whose card says nothing is open, lists the sections as rows that each open their section, and ends with Search and its shortcut.

#### Scenario: Closing the last tab

- **WHEN** a user closes the only Home tab
- **THEN** Home stays selected and shows an empty state offering Home, Tabs, Bots, Automations, Workflows, and Recordings

#### Scenario: Opening from the empty state

- **WHEN** a user activates Automations in the empty state
- **THEN** the Automations tab opens in front

#### Scenario: Home with no tabs in a wide window

- **WHEN** a user closes every Home tab in a window 1440px wide with the Home sidebar shown
- **THEN** the sections are rows in one column centred in Home's pane, at most 640px wide
