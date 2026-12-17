## MODIFIED Requirements

### Requirement: MCP permission policy settings

Settings > AI > Terminay MCP SHALL list the twelve permission groups and the Window messages policy under the **Enable Terminay MCP server** switch, each with a choice of **Ask permission**, **Always allow**, or **Never allow**. The defaults SHALL be Ask permission for Full automation management, Workflow templates, Change settings, and Server desktop, and Always allow for every other group and for Window messages. The policies SHALL be server-owned settings of the server that owns the MCP endpoint. They SHALL be the same for every project, terminal and chat on that server, and SHALL be shown and changed identically from desktop, web, and mobile clients. They SHALL be changeable only from Settings, never through MCP.

#### Scenario: Fresh settings

- **WHEN** a server starts with no stored MCP permission settings
- **THEN** both terminal groups, Read automations, Projects & windows, Read settings, App windows, Notifications, Connected server tools, and Window messages are Always allow, and Full automation management, Workflow templates, Change settings, and Server desktop are Ask permission

#### Scenario: Changed from a browser client

- **WHEN** a user sets Full terminal management to Ask permission from a browser client
- **THEN** the desktop client's settings show the same value and the next terminal-management call from any terminal on that server asks

#### Scenario: App Windows set to Ask Permission

- **WHEN** a user sets App windows to Ask permission and an agent calls `show_window`
- **THEN** the calling terminal's pane shows an approval prompt stating the window's title, and no window opens until the user allows it

#### Scenario: Notifications set to Ask Permission

- **WHEN** a user sets Notifications to Ask permission and an agent calls `send_notification`
- **THEN** the calling terminal's pane shows an approval prompt stating the notification's title and body, and no notification is added until the user allows it

#### Scenario: Notifications set to Never Allow

- **WHEN** a user sets Notifications to Never allow and an agent calls `send_notification`
- **THEN** the call is refused and no notification is added

#### Scenario: Changing a setting asks by default

- **WHEN** Pixel calls `update_settings` on a fresh server to set scrollback to 10000
- **THEN** the Pixel chat shows an approval naming the scrollback setting with its current and requested values, and nothing changes until a user allows it

#### Scenario: Creating a project does not ask by default

- **WHEN** a Home terminal's agent calls `create_project` on a fresh server
- **THEN** the project is created without an approval prompt

#### Scenario: Saving a template asks by default

- **WHEN** an agent in a project terminal calls `create_workflow_template` on a fresh server
- **THEN** the calling terminal's pane shows an approval prompt naming the template and its step titles, and no template is saved until a user allows it

#### Scenario: Server desktop asks by default

- **WHEN** an agent in a terminal calls `desktop_screenshot` on a fresh server whose desktop runs
- **THEN** the calling terminal's pane shows an approval prompt, and nothing is captured until a user allows it
