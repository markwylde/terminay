## ADDED Requirements

### Requirement: A project's colour mark is never a dot

Wherever a project's colour is shown as a mark beside its name — the compact chrome row, the compact switcher's header, search results and Needs-you list, and the project overflow switcher's button and menu — the mark SHALL be a small square with rounded corners, the shape of the project's tile in the switcher rail. It SHALL NOT be round, so that it can never be read as a status dot whatever colour the project has. Status dots SHALL stay round.

#### Scenario: Chrome row

- **WHEN** the compact chrome row names a project
- **THEN** the mark before the project name is a rounded square in the project's colour, not a circle

#### Scenario: Switcher header

- **WHEN** the compact switcher presents a project
- **THEN** its header shows the project's colour as a rounded square before the project name
