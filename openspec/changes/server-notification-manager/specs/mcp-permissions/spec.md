## MODIFIED Requirements

### Requirement: MCP permission groups

Every MCP operation other than `get_mcp_capabilities` SHALL belong to exactly one permission group, fixed in the server's operation table:

- **Read Terminals**: `list_terminals`, `read_terminal`, `search_terminal`, `get_terminal_status`, `wait_for_idle`, `wait_for_command`, and `wait_for_attention`.
- **Full Terminal Management**: `open_terminal`, `close_terminal`, `write_terminal`, `run_command`, `focus_terminal`, `rename_terminal`, `split_terminal`, and `set_workflow_title`.
- **Read Automations**: `list_automations`, `get_automation`, and `list_automation_runs`.
- **Full Automation Management**: `create_automation`, `update_automation`, `delete_automation`, `set_automation_enabled`, `run_automation`, and `stop_automation_run`.
- **App Windows**: `show_window`, `close_window`, and `list_windows`, and the opening of a window for a connected server's tool that declares a UI.
- **Notifications**: `send_notification` and `dismiss_notification`.
- **Connected Server Tools**: every tool offered by a connected MCP server, whether called by the agent or by that server's own view.
- **Server Desktop**: `desktop_screenshot`, `desktop_windows`, and `desktop_act`.

`get_mcp_capabilities` SHALL belong to no group and SHALL always be permitted after capability validation. An operation's group SHALL NEVER depend on its parameters, the caller, or its scope. A call to a connected server's tool that declares a UI SHALL be evaluated under Connected Server Tools to run and, separately, under App Windows to show its view; where App Windows does not permit it, the tool SHALL still run and no window SHALL open.

#### Scenario: Running a command

- **WHEN** an agent calls `run_command`
- **THEN** the server evaluates it under Full terminal management

#### Scenario: Running an automation now

- **WHEN** an agent calls `run_automation`
- **THEN** the server evaluates it under Full automation management

#### Scenario: Capability discovery

- **WHEN** every permission group is set to Never allow and an agent calls `get_mcp_capabilities`
- **THEN** the call succeeds

#### Scenario: Showing a window

- **WHEN** an agent calls `show_window`
- **THEN** the server evaluates it under App windows

#### Scenario: Calling a connected server's tool

- **WHEN** an agent calls `diagrams__draw`
- **THEN** the server evaluates it under Connected server tools

#### Scenario: Windows denied, tools allowed

- **WHEN** App windows is Never allow, Connected server tools is Always allow, and an agent calls a connected tool that declares a UI
- **THEN** the tool runs and returns its result, and no window opens

#### Scenario: Reading the layout

- **WHEN** an agent calls `get_layout`
- **THEN** the server evaluates it under Read terminals

#### Scenario: Arranging tabs

- **WHEN** an agent calls `arrange_tabs`
- **THEN** the server evaluates it under Full terminal management

#### Scenario: Sending a notification

- **WHEN** an agent calls `send_notification`
- **THEN** the server evaluates it under Notifications

#### Scenario: Renaming a project from either reach

- **WHEN** a project-reach agent and a workspace-reach agent each call `update_project`
- **THEN** the server evaluates both under Projects & windows

#### Scenario: Out-of-reach call never asks

- **WHEN** Change settings is Ask permission and an agent in a project terminal calls `update_settings`
- **THEN** the call fails with `out_of_scope` and no approval prompt appears

#### Scenario: Reading a workflow

- **WHEN** an agent calls `get_workflow`
- **THEN** the server evaluates it under Read terminals

#### Scenario: Reporting a workflow step

- **WHEN** an agent calls `update_workflow_step`
- **THEN** the server evaluates it under Full terminal management

#### Scenario: Reading a workflow template

- **WHEN** an agent calls `get_workflow_template`
- **THEN** the server evaluates it under Read terminals

#### Scenario: Saving a workflow template

- **WHEN** an agent calls `create_workflow_template`
- **THEN** the server evaluates it under Workflow templates

#### Scenario: Starting a workflow from a template

- **WHEN** an agent calls `create_workflow` with a `template_id`
- **THEN** the server evaluates it under Full terminal management only

#### Scenario: Titling a workflow

- **WHEN** an agent calls `set_workflow_title`
- **THEN** the server evaluates it under Full terminal management

#### Scenario: Acting on the server desktop

- **WHEN** an agent calls `desktop_act`
- **THEN** the server evaluates it under Server desktop

### Requirement: MCP permission policy settings

Settings > AI > Terminay MCP SHALL list the seven permission groups and the Window Messages policy under the **Enable Terminay MCP server** switch, each with a choice of **Ask Permission**, **Always Allow**, or **Never Allow**. The defaults SHALL be Always Allow for Read Terminals, Full Terminal Management, Read Automations, App Windows, Notifications, Connected Server Tools, and Window Messages, and Ask Permission for Full Automation Management. The policies SHALL be server-owned settings of the server that owns the MCP endpoint, SHALL be the same for every project and terminal on that server, and SHALL be shown and changed identically from desktop, web, and mobile clients.

#### Scenario: Fresh settings

- **WHEN** a server starts with no stored MCP permission settings
- **THEN** both terminal groups, Read automations, Projects & windows, Read settings, App windows, Notifications, Notifications, Connected server tools, and Window messages are Always allow, and Full automation management, Workflow templates, and Change settings are Ask permission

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
