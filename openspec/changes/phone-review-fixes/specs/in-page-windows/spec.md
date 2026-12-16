## MODIFIED Requirements

### Requirement: One frame for every in-page window

Every window or dialog Terminay presents inside the page SHALL be drawn in one shared frame: a title bar with the title and a close button at its trailing end, above a body. The frame SHALL supply border, radius, shadow and backdrop; content SHALL NOT draw a second frame, title or close control. This covers Settings, the Performance log, About, Edit Tab, Edit Project, MCP install, remote pairing, worktree sign-in, the shell profile editor and the application update dialog.

#### Scenario: Settings in a browser

- **WHEN** a user opens Settings on a host without native windows
- **THEN** it appears in the shared frame with a title bar reading "Settings" and a close button, and the content shows no second "Settings" heading or "Close" button

#### Scenario: About

- **WHEN** a user opens About Terminay on a host without native windows
- **THEN** it appears in the shared frame with a title bar and a close button, and the close button does not overlap the artwork

#### Scenario: Editing a tab or project

- **WHEN** a user opens Edit Tab or Edit Project in the page
- **THEN** it appears in the shared frame with a title bar naming what is being edited and a close button

#### Scenario: A small dialog

- **WHEN** the MCP install, remote pairing, worktree sign-in, shell profile editor, or application update dialog opens
- **THEN** it appears in the shared frame, identical in title bar, border, radius, shadow, and backdrop to every other dialog

#### Scenario: Not a window

- **WHEN** a confirmation prompt, the Command Bar, or the compact switcher opens
- **THEN** it is not drawn in the window frame

#### Scenario: A View options sheet is not a window

- **WHEN** a section's View options sheet opens on a phone
- **THEN** it is drawn as a sheet from the bottom edge with the top of the page still visible, without filling the viewport and without move, resize, or maximise affordances
