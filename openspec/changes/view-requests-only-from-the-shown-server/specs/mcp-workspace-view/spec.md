## ADDED Requirements

### Requirement: A window applies view requests only from the server it shows

A client window SHALL apply a view request only when it arrived on the connection to the server that window shows. It SHALL refuse a request from any other connection as `unavailable` at once, before it reads, waits for or changes anything, and the agent's tool SHALL fail with `renderer_unavailable`. A request that is waiting SHALL be refused once the window stops showing the server that asked. A window that shows no server SHALL refuse every view request. Showing Home SHALL be served on any connection, because it names nothing in the shown server's workspace and returns nothing from it.

#### Scenario: Another server asks for the layout

- **WHEN** a window shows server A's project and an agent on attached server B calls `get_layout` through that window
- **THEN** the call fails with `renderer_unavailable` and no pane tree of server A's project is returned

#### Scenario: Another server closes or arranges a tab

- **WHEN** a window shows server A's project and an agent on attached server B calls `close_tab` or `arrange_tabs` through that window
- **THEN** the call fails with `renderer_unavailable` and no tab of server A's project is closed or moved

#### Scenario: Another server names a project still on its way

- **WHEN** an agent on attached server B calls `focus_tab` naming a project through a window showing server A
- **THEN** the window refuses at once, without waiting for the project to arrive

#### Scenario: The window switches server while a request waits

- **WHEN** an agent on server A calls `focus_tab` naming a project still on its way, and the user switches the window to server B before it arrives
- **THEN** the request is refused and nothing in server B's workspace is focused or described

#### Scenario: Another server opens a workspace window

- **WHEN** an agent on attached server B calls `open_workspace_window` through a window showing server A
- **THEN** server B creates the window and reports `presented: false` with the reason, and no window is presented for server A

#### Scenario: Another server shows Home

- **WHEN** an agent on attached server B calls `focus_home` through a window showing server A
- **THEN** the window shows Home, as it does for server A

#### Scenario: Window showing no server

- **WHEN** a window has no server connection of its own and receives a view request
- **THEN** it refuses the request and changes nothing

#### Scenario: The shown server's own request

- **WHEN** an agent on the server a window shows calls `get_layout` or `arrange_tabs`, including while that window shows Home
- **THEN** the window serves it
