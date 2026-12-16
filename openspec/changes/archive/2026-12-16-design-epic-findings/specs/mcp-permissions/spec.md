## MODIFIED Requirements

### Requirement: MCP permission groups

Every MCP operation other than `get_mcp_capabilities` SHALL belong to exactly one permission group, fixed in the server's operation table:

- **Read terminals**: `list_terminals`, `read_terminal`, `search_terminal`, `get_terminal_status`, `get_layout`, `wait_for_idle`, `wait_for_command`, `wait_for_attention`, `get_workflow`, `list_workflow_templates`, and `get_workflow_template`.
- **Full terminal management**: `open_terminal`, `close_terminal`, `write_terminal`, `run_command`, `focus_terminal`, `rename_terminal`, `update_terminal`, `move_terminal_to_project`, `split_terminal`, `focus_tab`, `move_tab`, `resize_pane`, `arrange_tabs`, `focus_project`, `focus_home`, `select_folder`, `create_folder`, `rename_folder`, `delete_folder`, `reorder_folders`, `move_tab_to_folder`, `open_file`, `close_tab`, `list_macros`, `run_macro`, `cancel_macro`, `create_workflow`, `update_workflow_step`, and `set_workflow_title`.
- **Workflow templates**: `create_workflow_template`, `update_workflow_template`, and `delete_workflow_template`.
- **Read automations**: `list_automations`, `get_automation`, and `list_automation_runs`.
- **Full automation management**: `create_automation`, `update_automation`, `delete_automation`, `set_automation_enabled`, `run_automation`, `stop_automation_run`, `remove_automation_run`, `prune_automation_runs`, and `dismiss_missed_runs`.
- **Projects & windows**: `list_projects`, `list_recent_folders`, `create_project`, `update_project`, `move_project`, `close_project`, `list_workspace_windows`, `open_workspace_window`, `rename_workspace_window`, and `close_workspace_window`.
- **Read settings**: `get_settings` and `list_shell_profiles`.
- **Change settings**: `update_settings`, `save_shell_profile`, `delete_shell_profile`, `reorder_shell_profiles`, and `set_default_shell_profile`.
- **App windows**: `show_window`, `close_window`, and `list_windows`, and the opening of a window for a connected server's tool that declares a UI.
- **Notifications**: `send_notification`, `list_notifications`, and `dismiss_notification`.
- **Connected server tools**: every tool offered by a connected MCP server, whether called by the agent or by that server's own view.

`get_mcp_capabilities` SHALL belong to no group and SHALL always be permitted after capability validation. An operation's group SHALL NEVER depend on its parameters, the caller, or its scope. Whether the caller's reach may use an operation SHALL be decided separately from its group, and before the policy is evaluated, so that a call outside the caller's reach never asks. A call to a connected server's tool that declares a UI SHALL be evaluated under Connected server tools to run and, separately, under App windows to show its view. Where App windows does not permit it, the tool SHALL still run and no window SHALL open.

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

### Requirement: MCP permission policy settings

Settings > AI > Terminay MCP SHALL list the eleven permission groups and the Window messages policy under the **Enable Terminay MCP server** switch, each with a choice of **Ask permission**, **Always allow**, or **Never allow**. The defaults SHALL be Ask permission for Full automation management, Workflow templates, and Change settings, and Always allow for every other group and for Window messages. The policies SHALL be server-owned settings of the server that owns the MCP endpoint. They SHALL be the same for every project, terminal and chat on that server, and SHALL be shown and changed identically from desktop, web, and mobile clients. They SHALL be changeable only from Settings, never through MCP.

#### Scenario: Fresh settings

- **WHEN** a server starts with no stored MCP permission settings
- **THEN** both terminal groups, Read automations, Projects & windows, Read settings, App windows, Notifications, Connected server tools, and Window messages are Always allow, and Full automation management, Workflow templates, and Change settings are Ask permission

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

### Requirement: Window Messages policy

A message that an app window sends for the conversation SHALL be evaluated on the server under a **Window messages** policy before anything is written to the terminal. The policy SHALL be Ask permission, Always allow, or Never allow, SHALL default to Always allow, and SHALL be a server-owned setting listed with the MCP permission groups. Under Ask permission the request SHALL create a pending approval shown inline in the owning terminal's pane, stating the window's title and the complete text to be typed, with Allow one time, Allow this session, and Decline; a session grant SHALL cover later messages from windows of that terminal. Under Never allow the view SHALL receive a refusal and nothing SHALL be written.

#### Scenario: Default

- **WHEN** a server has no stored setting and a window sends a message
- **THEN** the message is typed into the owning terminal without a prompt

#### Scenario: Ask Permission

- **WHEN** Window messages is Ask permission and the window "Deploy configurator" in Terminal 1 sends "Deploy api to eu-west-1"
- **THEN** Terminal 1's pane shows a prompt naming the window and the full text, and nothing is typed until the user allows it

#### Scenario: Never Allow

- **WHEN** Window messages is Never allow and a window sends a message
- **THEN** the view receives a refusal and nothing is written to the terminal
