## MODIFIED Requirements

### Requirement: Projects awaiting a start choice

A project created from the UI without a root SHALL be held by its server as awaiting a start choice. While it awaits a choice it SHALL have no root, no terminal, and no panels, and every client of that server SHALL present it the same way. The state SHALL persist across client reconnects and server restarts until a start choice is made. Closing a project that awaits a start choice SHALL proceed immediately, with no close warning.

New project SHALL work without an active project workspace.

#### Scenario: Created without a root

- **WHEN** a user creates a project from the project bar, the File menu, or the compact switcher
- **THEN** the server commits it awaiting a start choice, with no root and no terminal

#### Scenario: Seen from a second client

- **WHEN** a project awaits a start choice and another client of the same server shows it
- **THEN** that client shows the same start chooser

#### Scenario: Closing before choosing

- **WHEN** a user closes a project that awaits a start choice
- **THEN** it closes immediately with no warning

#### Scenario: New project from Home

- **WHEN** a user invokes New project from the Desktop menu, the browser menu, or the configured shortcut while Home is in front, with or without other open projects
- **THEN** the window creates one project through its existing server-backed creation flow and shows that project's start chooser

#### Scenario: New project from a start chooser

- **WHEN** a user invokes New project from the Desktop menu, the browser menu, or the configured shortcut while a project awaits its start choice
- **THEN** the window shows a separate new project's start chooser and the earlier project remains open and awaiting its own choice
