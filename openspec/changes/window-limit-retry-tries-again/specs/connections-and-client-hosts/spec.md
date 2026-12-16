## ADDED Requirements

### Requirement: Retry after a window-limit refusal tries again

When a server refuses a Desktop window's reconnect because the device already has as many windows connected as it allows, **Retry connection** in that window and a reload of that window's document SHALL each make one fresh connection attempt. Requests the workspace makes on its own SHALL NOT make one: they SHALL be answered with the refusal, including in a reloaded document that has not yet been given a connection.

#### Scenario: Retry after another window closes

- **WHEN** a window shows "Too many windows connected to this server", the user closes another window on that server, and presses Retry
- **THEN** Desktop makes one fresh attempt and the window reconnects

#### Scenario: Retry while the server is still full

- **WHEN** a window shows "Too many windows connected to this server" and the user presses Retry while the server still has no free window
- **THEN** Desktop makes one fresh attempt, the window shows the same refusal again, and Desktop makes no further attempt on its own

#### Scenario: The workspace's own recovery does not retry the refusal

- **WHEN** a window holds a too-many-windows refusal and time passes or the workspace asks to recover on its own
- **THEN** Desktop makes no further connection attempt and answers with the refusal

#### Scenario: Reload after another window closes

- **WHEN** a window holds a too-many-windows refusal, another window on that server closes, and the window is reloaded
- **THEN** Desktop makes one fresh attempt and the reloaded window reconnects

#### Scenario: Reload while the server is still full

- **WHEN** a window holds a too-many-windows refusal and is reloaded while the server still has no free window
- **THEN** Desktop makes one fresh attempt, the reloaded window shows "Too many windows connected to this server" without waiting out the connection deadline, and pressing Retry there after another window closes makes one fresh attempt and reconnects
