## RENAMED Requirements

- FROM: `### Requirement: The start chooser is a page with a card of recent projects`
- TO: `### Requirement: The start chooser is a launch page`

## MODIFIED Requirements

### Requirement: The start chooser is a launch page
The start chooser SHALL be a launch page whose heading names the project being started, with the owning server's name under it when more than one connection is attached. **Open a folder** and **Home directory** SHALL be rows in a Start card, each with its icon in the project's colour and a second line saying what it does, and unavailable while a choice is being committed. Recent projects SHALL be a named card in the same column, whose first row is its search when there are projects to search, with one row for each project and Forget as a button with words. The two cards SHALL share both edges.

#### Scenario: No recent projects
- **WHEN** a user opens a new project with no recent projects
- **THEN** the Recent projects card says there are none yet

#### Scenario: A wide window
- **WHEN** a new project's chooser is shown in a window 1440px wide
- **THEN** the Start card and the Recent projects card share one centred column at most 640px wide, and each recent project's Forget is within 640px of its name

#### Scenario: A choice being committed
- **WHEN** the user has chosen Home directory and the server has not yet answered
- **THEN** both starts are unavailable and a second press does nothing
