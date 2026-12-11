## ADDED Requirements

### Requirement: A window applies view requests only from the server it shows

A client window SHALL apply a view request only while it shows the server whose connection sent it. It SHALL refuse any other request as `unavailable` before reading, waiting for or changing anything, and SHALL refuse a waiting request once the window stops showing that server; the agent's tool then fails with `renderer_unavailable`. Showing Home SHALL be served on any connection.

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

- **WHEN** a window whose own server is not connected receives any view request but showing Home
- **THEN** it refuses the request and changes nothing

#### Scenario: The shown server's own request

- **WHEN** an agent on the server a window shows calls `get_layout` or `arrange_tabs`, including while that window shows Home
- **THEN** the window serves it
