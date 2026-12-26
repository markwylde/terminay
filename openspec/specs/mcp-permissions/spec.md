# mcp-permissions Specification

## Purpose
Terminay lets the user decide, per kind of operation, what agents may do through the Terminay MCP server: each permission group is set to ask, always allow, or never allow, and an operation that asks waits on an inline prompt in the calling terminal that any authorized client can answer.

## Requirements

### Requirement: MCP permission groups

Every MCP operation other than `get_mcp_capabilities` SHALL belong to exactly one permission group, fixed in the server's operation table:

- **Read terminals**: `list_terminals`, `read_terminal`, `search_terminal`, `get_terminal_status`, `get_layout`, `wait_for_idle`, `wait_for_command`, `wait_for_attention`, `list_workflows`, `get_workflow`, `list_workflow_templates`, and `get_workflow_template`.
- **Full terminal management**: `open_terminal`, `close_terminal`, `write_terminal`, `run_command`, `focus_terminal`, `rename_terminal`, `update_terminal`, `move_terminal_to_project`, `split_terminal`, `focus_tab`, `move_tab`, `resize_pane`, `arrange_tabs`, `focus_project`, `focus_home`, `select_folder`, `create_folder`, `rename_folder`, `delete_folder`, `reorder_folders`, `move_tab_to_folder`, `open_file`, `close_tab`, `list_macros`, `run_macro`, `cancel_macro`, `create_workflow`, `update_workflow`, `update_workflow_step`, `set_workflow_title`, and `delete_workflow`.
- **Workflow templates**: `create_workflow_template`, `update_workflow_template`, and `delete_workflow_template`.
- **Read automations**: `list_automations`, `get_automation`, and `list_automation_runs`.
- **Full automation management**: `create_automation`, `update_automation`, `delete_automation`, `set_automation_enabled`, `run_automation`, `stop_automation_run`, `remove_automation_run`, `prune_automation_runs`, and `dismiss_missed_runs`.
- **Projects & windows**: `list_projects`, `list_recent_folders`, `create_project`, `update_project`, `move_project`, `close_project`, `list_workspace_windows`, `open_workspace_window`, `rename_workspace_window`, and `close_workspace_window`.
- **Read settings**: `get_settings` and `list_shell_profiles`.
- **Change settings**: `update_settings`, `save_shell_profile`, `delete_shell_profile`, `reorder_shell_profiles`, and `set_default_shell_profile`.
- **App windows**: `show_window`, `close_window`, and `list_windows`, and the opening of a window for a connected server's tool that declares a UI.
- **Notifications**: `send_notification`, `list_notifications`, and `dismiss_notification`.
- **Connected server tools**: every tool offered by a connected MCP server, whether called by the agent or by that server's own view.
- **Server desktop**: `desktop_screenshot`, `desktop_windows`, and `desktop_act`.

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

#### Scenario: Acting on the server desktop

- **WHEN** an agent calls `desktop_act`
- **THEN** the server evaluates it under Server desktop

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

### Requirement: Server-side permission enforcement

The server SHALL evaluate the permission policy after validating the capability and before dispatching an operation's handler, on every request. The evaluation SHALL use only the operation's group, the server's stored policy, and session grants held for the calling terminal's capability. It SHALL NEVER use UI focus, renderer state, terminal title, process name, cwd, or caller-supplied fields. An operation that is not permitted SHALL have no side effect.

#### Scenario: Always Allow

- **WHEN** an operation's group is Always Allow
- **THEN** the handler runs without a prompt

#### Scenario: Caller claims prior approval

- **WHEN** a request carries a parameter claiming it was already approved
- **THEN** the claim is ignored and the policy is evaluated normally

### Requirement: Never Allow refusal

An operation whose group is Never Allow SHALL be refused immediately with a stable `permission_denied` error. The error SHALL name the permission group and SHALL say that the user can change it in Settings > AI > Terminay MCP. It SHALL NOT show a prompt and SHALL NOT reveal anything about the target of the request.

#### Scenario: Automation reads denied

- **WHEN** Read Automations is Never Allow and an agent calls `list_automations`
- **THEN** it receives `permission_denied` naming Read Automations, and no prompt appears

### Requirement: Inline approval prompt

An operation whose group is Ask Permission, with no session grant covering it, SHALL create a pending approval on the server and wait for a decision, unless the calling capability is a bot execution's (see Bot execution callers do not prompt). When the calling capability is a terminal's, each client that shows the calling terminal SHALL present the pending approval inline with that terminal's pane, at the bottom of the pane directly below the terminal output and the app-window rail, never as a modal, dialog, or separate window. When the calling capability is a chat's, each client that shows that chat SHALL present it as an approval entry in the chat. This applies in the desktop, web, and mobile layouts. The prompt SHALL state:

- the agent: for a terminal caller, the agent detected in the calling terminal where known and "An agent" otherwise; for a chat, the chat's title with its provider;
- for a terminal caller, the calling terminal's display title;
- a plain-words summary of the requested action;
- the full details the operation would apply: for an automation, its name, trigger, action including the complete command or text, and settings; for an edit, which fields change; for a terminal write or command, the target terminal's display title and the complete text.

The prompt SHALL offer **Allow one time**, **Allow this session**, and **Decline**. While a calling terminal is not visible, its tab SHALL show that it needs attention. A chat SHALL show that it needs attention wherever a client lists it.

#### Scenario: Agent adds an automation

- **WHEN** Full Automation Management is Ask Permission and Claude in "Terminal 1" calls `create_automation` for "Email digest" with a schedule of every 10 seconds
- **THEN** Terminal 1's pane shows a prompt such as "Claude in Terminal 1 wants to add the automation 'Email digest', which runs every 10 seconds", with the full command, and the buttons Allow one time, Allow this session, and Decline

#### Scenario: Prompt sits below the terminal output

- **WHEN** a pending approval exists for a terminal and a client shows that terminal's pane
- **THEN** the prompt spans the terminal's width directly below the terminal output, its bottom edge on the bottom of the terminal's area, and the terminal output above it stays visible

#### Scenario: Details open upward

- **WHEN** the user opens the prompt's details
- **THEN** the prompt grows upward from the bottom of the pane and Allow one time, Allow this session and Decline stay visible at its bottom

#### Scenario: Prompt with an app window open

- **WHEN** an app window is open over a terminal and that terminal's agent asks for permission
- **THEN** the prompt sits below the area the app window occupies, and no part of the window covers the prompt or its buttons

#### Scenario: Prompt with a notice showing

- **WHEN** a terminal shows a notice or progress at its bottom, such as a paste in progress, and its agent asks for permission
- **THEN** the notice moves up to sit above the prompt, and neither covers the other

#### Scenario: Prompt on a phone

- **WHEN** a pending approval exists and a user views the calling terminal from a mobile browser
- **THEN** the prompt appears at the bottom of that terminal's view, below its output and above the phone's terminal keys, and can be answered there

#### Scenario: Calling terminal in a background tab

- **WHEN** a pending approval exists for a terminal whose tab is not selected
- **THEN** that tab shows that it needs attention, and selecting it shows the prompt

#### Scenario: A chat runs a command

- **WHEN** Full Terminal Management is Ask Permission and the chat "Pixel" on Claude Code calls `run_command` with `npm test` in the terminal titled "api"
- **THEN** the chat shows a prompt such as "Pixel (Claude Code) wants to run `npm test` in api" with the buttons Allow one time, Allow this session, and Decline, and no terminal pane shows a prompt

### Requirement: Approval decisions

Any client attached to the owning server with authority to create terminals on it SHALL be able to decide a pending approval. The first decision SHALL resolve it, and the prompt SHALL then disappear from every client. A decision from a client without that authority SHALL be refused. The outcomes SHALL be:

- **Allow one time** runs the operation once.
- **Allow this session** runs the operation and records a session grant.
- **Decline** refuses it with a stable `permission_declined` error.

A decision SHALL apply only to the pending approval it names.

#### Scenario: Two clients show the prompt

- **WHEN** the desktop and a phone both show the same pending approval and the user taps Allow one time on the phone
- **THEN** the operation runs once and the prompt disappears from both clients

#### Scenario: Decline

- **WHEN** the user chooses Decline
- **THEN** the agent receives `permission_declined` and nothing changes

#### Scenario: Viewer without authority

- **WHEN** a client without terminal-create authority on the server tries to decide an approval
- **THEN** the decision is refused and the approval stays pending

### Requirement: Approval binds the exact request

An approval SHALL authorize only the exact operation and parameters that were shown in the prompt. The server SHALL retain the validated request from when the approval was created and SHALL execute that request, never a re-sent or altered one. The server SHALL revalidate the operation's targets when it executes. If a target changed or disappeared while the approval was pending, the operation SHALL fail with its ordinary error rather than act on the new state.

#### Scenario: Automation edited while pending

- **WHEN** an approval to update an automation is pending and a user edits that automation in Home before approving
- **THEN** the approved update fails with a conflict and does not overwrite the user's edit

#### Scenario: Titles change while a terminal write is pending

- **WHEN** an approval to run a command in a terminal is pending, terminal titles change, and the user allows it
- **THEN** the command is typed into the terminal the request's handle names and into no other

#### Scenario: Target terminal ends while pending

- **WHEN** the target terminal of a pending terminal write ends and the user then allows it
- **THEN** the call fails with `terminal_not_found` and nothing is typed anywhere

### Requirement: Session grants

A session grant SHALL allow one permission group for one calling capability without further prompts. For a terminal, it SHALL end when that terminal's capability is revoked or replaced, which happens on terminal exit, a move to another project, leaving or entering the automation terminal space, MCP disablement, or server restart. For a chat, it SHALL end when the chat's capability is revoked, which happens when its provider session ends, the chat is cleared or closed, MCP is disabled, or the server restarts. A session grant SHALL NEVER be persisted. It SHALL NEVER apply to another capability: a terminal's grant does not apply to a split, to a terminal the caller opened, or to a chat, and a chat's grant does not apply to any terminal or other chat. A session grant SHALL NEVER override a Never Allow policy.

#### Scenario: Second call after Allow this session

- **WHEN** the user chose Allow this session for Full Automation Management from Terminal 1 and the same agent then calls `delete_automation`
- **THEN** it runs without a prompt

#### Scenario: Another terminal

- **WHEN** Terminal 1 holds a session grant and an agent in Terminal 2 calls `create_automation`
- **THEN** Terminal 2's pane shows a prompt

#### Scenario: Terminal exits

- **WHEN** Terminal 1 exits and a new terminal is opened in its place
- **THEN** the new terminal holds no session grant

#### Scenario: Chat cleared

- **WHEN** the user chose Allow this session for Full Terminal Management in a chat and then clears that chat
- **THEN** the chat's next `run_command` shows a prompt again

### Requirement: Pending approval lifecycle

A pending approval SHALL have no time limit. It SHALL end only when:

- a user decides it;
- the MCP caller cancels the request or disconnects;
- the calling capability is revoked or replaced;
- MCP is disabled;
- the server restarts;
- the group's policy changes.

Every ending other than a decision SHALL refuse the operation without side effects and remove the prompt from every client. A policy change to Always Allow SHALL run the pending operation, and a change to Never Allow SHALL refuse it with `permission_denied`. Any change to a group's policy SHALL end all session grants for that group. Each calling capability SHALL hold a bounded number of pending approvals, shown one at a time in request order. A request beyond the bound SHALL fail with a stable `approval_queue_full` error.

#### Scenario: Agent process killed

- **WHEN** an approval is pending and the agent process is interrupted so its MCP request is cancelled
- **THEN** the prompt disappears and nothing runs

#### Scenario: Left unanswered overnight

- **WHEN** an approval is pending and nobody answers it for hours while the terminal stays open
- **THEN** it is still pending and answerable

#### Scenario: Policy switched to Never Allow while pending

- **WHEN** an approval for Full Automation Management is pending and the user sets that group to Never Allow
- **THEN** the request fails with `permission_denied` and the prompt disappears

#### Scenario: Several requests at once

- **WHEN** an agent issues three automation-management calls concurrently from one terminal
- **THEN** the pane shows one prompt at a time, in request order

#### Scenario: User stops a chat while an approval is pending

- **WHEN** a chat's approval is pending and the user presses Stop in that chat
- **THEN** the turn is cancelled, the MCP request is cancelled, the approval actions disappear from every client, and nothing runs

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

### Requirement: Window message approvals name attachments

A window message that carries attachments SHALL be evaluated under the Window Messages policy once, as one message, before any attachment is uploaded. Under Ask Permission the pending approval SHALL state, with the window's title and the complete text, each attachment's offered name and size. Declining SHALL upload nothing and write nothing. Under Never Allow the view SHALL receive a refusal and nothing SHALL be uploaded or written.

#### Scenario: Ask Permission with a photo

- **WHEN** Window Messages is Ask Permission and a window in Terminal 1 sends "Here is the error" with `screenshot.png` of 2 MiB
- **THEN** Terminal 1's pane shows a prompt with the window's title, the full text, and `screenshot.png` with its size, and nothing is uploaded or typed until the user allows it

#### Scenario: Declined with attachments

- **WHEN** the user declines that prompt
- **THEN** no file is written to the scratch directory and nothing is typed into the terminal

#### Scenario: Never Allow with attachments

- **WHEN** Window Messages is Never Allow and a window sends a message with an attachment
- **THEN** the view receives a refusal, and nothing is uploaded or written

### Requirement: Bot execution callers do not prompt

Turning on a bot's Terminay MCP access SHALL be the user's standing approval for that bot. For a bot execution caller, an operation whose group is Ask Permission SHALL run as though it were Always Allow, with no pending approval, prompt or notification. Never Allow SHALL refuse it with `permission_denied`. A bot execution caller SHALL hold no session grants and no pending approvals. Each call SHALL read the group's current policy. The bot's own approval mode SHALL NOT affect this.

#### Scenario: Ask Permission group from a bot

- **WHEN** Full Terminal Management is Ask Permission and a bot execution with Terminay MCP access calls `run_command` with `npm test` in the terminal titled "api"
- **THEN** the command runs at once, and no client shows an approval prompt

#### Scenario: Never Allow group from a bot

- **WHEN** Full Automation Management is Never Allow and a bot execution with Terminay MCP access calls `create_automation`
- **THEN** it receives `permission_denied` and nothing changes

#### Scenario: Policy changes during an execution

- **WHEN** a bot execution has run `run_command` and the user then sets Full Terminal Management to Never Allow
- **THEN** that execution's next `run_command` receives `permission_denied`

#### Scenario: Ask me bot

- **WHEN** a bot whose approval mode is Ask me, with Terminay MCP access, calls `create_project` while Change Projects is Ask Permission
- **THEN** Terminay creates no MCP approval, and any prompt shown comes only from the agent's own permission request

### Requirement: Every server enforces the permission policy

Every Terminay Server that serves the MCP control endpoint SHALL compose the approval service and enforce the permission policy, whether Desktop embeds it or it runs standalone. A server SHALL NOT serve MCP operations without it, and SHALL advertise `mcp-approvals.v1` to every client that attaches.

#### Scenario: Ask First on a standalone server

- **WHEN** an agent in a terminal on a standalone server calls a tool whose group is Ask First
- **THEN** the client presenting that terminal shows the inline approval prompt, and the tool runs only once the user approves

### Requirement: Terminal write approval details

An approval prompt for writing to a terminal SHALL state, in the order they are written, its text, every named key it presses or that it presses none, and whether it submits. Its summary SHALL name the keys it presses and whether it submits, so a collapsed prompt never reads as typing alone.

#### Scenario: A terminal write that presses Enter
- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` on Terminal 1 with the text `rm -rf ~/x` and the keys `Enter`
- **THEN** the prompt reads that it wants to type into Terminal 1, then press Enter, and its details show Text `rm -rf ~/x`, Keys `Enter`, and Submit `No`

#### Scenario: A terminal write with several keys that submits
- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` with no text, the keys `Ctrl+C` and `Ctrl+D`, and submit
- **THEN** the prompt's details show Keys `Ctrl+C, Ctrl+D`, in that order, and Submit `Yes`, and its summary names both keys and the submit

#### Scenario: A terminal write with no keys
- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` with the text `ls` and no keys
- **THEN** the prompt's details show Text `ls`, Keys `None`, and Submit `No`

### Requirement: Terminal write text names the keys it presses

Terminal-write text is written exactly, so a line break in it presses Enter and another control character presses its key. A prompt whose text contains a line break or another control character SHALL say so in its summary, and SHALL show each control character other than a line feed or tab as a visible symbol.

#### Scenario: Text that carries a carriage return

- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` with the text `rm -rf ~/x` followed by a carriage return, and no keys
- **THEN** the prompt reads that it wants to type into the terminal with line breaks that press Enter, and its Text detail shows the carriage return as a visible symbol

### Requirement: Terminal open approval details

An approval prompt for opening a terminal SHALL state its name and working directory when given, the shell profile it starts, its split placement when it is split, and the project it opens in as the server would resolve it, including the project it defaults to.

#### Scenario: Opening a terminal names its profile and project
- **WHEN** Full Terminal Management is Ask Permission and an agent with workspace reach calls `open_terminal` named "Builds" in `/srv/app` with the shell profile "Zsh login" in the project "API"
- **THEN** the prompt's details show Name "Builds", Working directory `/srv/app`, Shell profile "Zsh login" with its id, and Project "API"

#### Scenario: Opening a terminal from a project terminal with no profile or project
- **WHEN** Full Terminal Management is Ask Permission and an agent in a terminal of the project "API" calls `open_terminal` with no shell profile and no project
- **THEN** the prompt's details show Shell profile `Default` and Project "API"

#### Scenario: Opening a terminal with workspace reach and no project
- **WHEN** Full Terminal Management is Ask Permission and a workspace-reach caller calls `open_terminal` with no project and no split, even before the automation space exists
- **THEN** the prompt's details show Project "Automations"

#### Scenario: A chat splits a terminal with no tab named

- **WHEN** Full Terminal Management is Ask Permission and a chat calls `open_terminal` split to the right, naming no tab and no project
- **THEN** the prompt's details show Split `right of the tab in front` and a Project that names the project its window shows, or the automation space when the window shows none

#### Scenario: Opening a split beside a tab in another project
- **WHEN** Full Terminal Management is Ask Permission and a workspace-reach caller calls `open_terminal` split to the right beside the tab "api server" in the project "API", naming no project
- **THEN** the prompt's details show Split `right of api server` and Project "API"

### Requirement: Shell profile approval details

An approval prompt for saving a shell profile SHALL state every value the call gives: its name, what it runs (with a WSL shell path), its arguments, its startup mode, its icon and color, and each environment variable with its value, or that it is unset. Each argument and each variable SHALL be its own detail. A prompt for a new profile that gives no startup mode SHALL state the default it gets. A line break, other control character or bidirectional control in what it runs, an argument or a variable SHALL be shown as a visible symbol, so one never reads as two. More arguments or variables than a profile holds SHALL be refused before anyone is asked.

#### Scenario: New profile with no startup mode

- **WHEN** an agent asks to add a profile and gives no startup mode
- **THEN** the prompt states the default startup mode

#### Scenario: A value with a line break

- **WHEN** a variable's value holds a line break followed by `FAKE=1`
- **THEN** the prompt shows one line for that variable, with the break as a visible symbol

#### Scenario: Environment values are shown

- **WHEN** an agent asks to save a profile with `BASH_ENV=/tmp/evil.sh`, `HOME` unset and the login startup mode
- **THEN** the prompt states `BASH_ENV=/tmp/evil.sh`, that `HOME` is unset, and the login startup mode

### Requirement: Workflow approval details

An approval prompt for creating or changing a workflow or a workflow template SHALL state the opening prompt and, for each step, its title and prompt, as far as the call gives them. A prompt for attaching a copy of a workflow template SHALL name the template and state the opening prompt and steps it copies. A prompt for creating a workflow SHALL also state its pull request address and the workflow it replaces when given. A template that cannot be shown SHALL be refused before anyone is asked. If the template changes or is deleted while the approval is pending, the copy SHALL fail with `conflict`.

#### Scenario: Template changes while waiting

- **WHEN** the template "Ship" is changed while its copy waits for approval and the user then allows it
- **THEN** the agent receives `conflict` and nothing is attached

#### Scenario: Step prompts are shown

- **WHEN** an agent asks to create a workflow with an opening prompt and a step "Check" with its own prompt
- **THEN** the prompt states the opening prompt, "Check" and the step's prompt

#### Scenario: Attaching a template

- **WHEN** an agent asks to attach a copy of the template "Ship"
- **THEN** the prompt names "Ship" and states its opening prompt and each step's prompt

### Requirement: Workspace item approval details

An approval prompt for closing a tab, deleting a folder or closing a workspace window SHALL name it, and one for reordering folders SHALL list their names in the new order with their project. A tab the server holds no record of SHALL be named by its id. A tab, folder or window the caller cannot reach SHALL be refused before anyone is asked, as SHALL a folder order that leaves a folder out.

#### Scenario: Deleting a folder

- **WHEN** an agent asks to delete the folder "Docs" of the project "API"
- **THEN** the prompt names "Docs" and "API"

#### Scenario: Folder out of reach

- **WHEN** an agent asks to delete a folder outside its reach
- **THEN** it receives `not_found` and no prompt appears

### Requirement: Malformed terminal writes and opens are refused before asking

When the policy would ask, a terminal write or open whose parameters are invalid SHALL be refused as a bad request before any approval is created, so no one is asked to allow a call that cannot run. Never Allow SHALL still refuse such a call with `permission_denied`.

#### Scenario: A malformed terminal write is refused without asking
- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` with a key that is not a named key, or with nothing to write
- **THEN** the call fails as a bad request and no prompt is shown

#### Scenario: Never Allow wins over a malformed request

- **WHEN** Full Terminal Management is Never Allow and an agent calls `write_terminal` with nothing to write
- **THEN** the call fails with `permission_denied`, not as a bad request

### Requirement: Carrying a window's content in parts never asks

The internal operation `stage_window_content`, which carries part of a large window document or data from a terminal's MCP adapter to the server, SHALL belong to App Windows. It SHALL never ask: Never Allow on App Windows SHALL refuse it, and Ask Permission and Always Allow SHALL let it through without an approval prompt. The `show_window` call that uses the parts SHALL be evaluated under App Windows as any other, so a user who asks about windows is asked once per window, however many parts its content took.

#### Scenario: A large window under Ask Permission

- **WHEN** App Windows is Ask Permission and an agent shows a window whose document travels in five parts
- **THEN** no prompt appears for the parts, and one approval prompt appears for the window

#### Scenario: Windows never allowed

- **WHEN** App Windows is Never Allow and an agent's adapter sends part of a window's document
- **THEN** the part is refused with `permission_denied` and nothing is kept
