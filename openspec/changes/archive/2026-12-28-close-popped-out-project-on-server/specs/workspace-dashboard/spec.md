## MODIFIED Requirements

### Requirement: The main window outlives its last project

Closing the last project in the window that presents a workspace's first view SHALL NOT close that window. The window SHALL stay open with no project and SHALL show Home, and the workspace view SHALL remain, holding no project. While a window holds no project it SHALL show Home whatever Home selection it remembers, and project-scoped commands SHALL act on nothing. Creating a project from such a window SHALL create it awaiting a start choice, SHALL leave Home, and SHALL show that project's start chooser. Closing the last project in a popped-out window SHALL close that project on its server, and only then remove the emptied view and close that window. If the server refuses either step, the window SHALL stay open. Cancelling the close SHALL change nothing.

#### Scenario: Closing the only project

- **WHEN** a user closes the only project in the main window
- **THEN** the window stays open, no project tab is shown, and Home is selected

#### Scenario: A project from an empty window

- **WHEN** a user creates a project in a window that holds none
- **THEN** it is created awaiting a start choice, Home is left, and the project's start chooser is shown with its first start action focused

#### Scenario: A popped-out window

- **WHEN** a user closes the last project in a popped-out window
- **THEN** the project and its terminals are closed on the server, its emptied view is removed, and then that window closes

#### Scenario: Cancelling in a popped-out window

- **WHEN** a user cancels closing the last project in a popped-out window
- **THEN** the project, its terminals and the window stay

#### Scenario: The server does not close the project

- **WHEN** closing the last project in a popped-out window fails on the server
- **THEN** the project stays in the window, the failure is shown, and the window stays open

#### Scenario: The emptied view cannot be removed

- **WHEN** the project is closed but the server refuses to remove the view, as when another project has arrived in it
- **THEN** the window stays open
