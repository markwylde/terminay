## MODIFIED Requirements

### Requirement: Opening a workflow's terminal

Each column's heading, the workflow's label, SHALL be the control that opens its terminal, exactly as activating that terminal's row on the dashboard does, including for a terminal in the automation space or in a project another workspace view shows. The heading SHALL be reachable with the keyboard and activated with Enter or Space, and its accessible name SHALL begin with the label's visible text and say that it opens the terminal. The column SHALL have no other open control, so the heading has the header's full width. A column rendered before its terminal went away SHALL do nothing when activated. The section SHALL NOT change any workflow or step, and SHALL NOT type into any terminal.

#### Scenario: Opening the terminal

- **WHEN** a user activates the heading of a column whose terminal is in a project of this window
- **THEN** the project is selected, Home is left, and that terminal is focused

#### Scenario: Opening from the keyboard

- **WHEN** a user moves focus to a column's heading with Tab and presses Enter
- **THEN** that column's terminal opens as it does when the heading is clicked

#### Scenario: The heading uses the header's full width

- **WHEN** a column shows a workflow titled "#839 Too eager wrapping on workflows"
- **THEN** the column has no separate Open button, and the heading's right edge is the header's content edge, so it wraps only where the column ends

#### Scenario: Spoken name of an untitled workflow

- **WHEN** a workflow has no title and its terminal is titled "issue-35"
- **THEN** its heading's accessible name is "issue-35, open terminal", without the title twice

#### Scenario: Automation terminal

- **WHEN** a user activates the heading of a column whose terminal is in the automation space
- **THEN** Home stays selected and that terminal opens in a Home tab, as from the dashboard

#### Scenario: Stale column

- **WHEN** a user activates the heading of a column whose terminal was closed a moment before
- **THEN** nothing is opened and no error is shown

### Requirement: Unrestorable workflow column

A workflow that could not be restored SHALL be shown as a column whose heading is "Workflow could not be restored", names its terminal and project, and has the Needs you tone. Its heading SHALL be its only control, and SHALL open its terminal. For text filtering it SHALL match on its terminal title and project name, and grouped by Workflow it SHALL be in a group of that name.

#### Scenario: Unrestorable

- **WHEN** a terminal's workflow could not be restored
- **THEN** its column's heading says "Workflow could not be restored", the column names the terminal and counts toward Needs you, and the heading is the control that opens that terminal

### Requirement: Touch-sized controls on a narrow width

While narrow, every control in the toolbar and View options, every project filter entry, and each column's fold control SHALL be at least 36 CSS pixels tall, and each column's heading SHALL respond to a press anywhere within a band at least 36 CSS pixels tall centred on it, without the heading itself growing taller than its text.

#### Scenario: Control size on a phone

- **WHEN** a phone shows the Workflows section with View options expanded
- **THEN** no toolbar control, project filter entry, or fold control is less than 36 pixels tall, and each column heading's press area is at least 36 pixels tall
