## MODIFIED Requirements

### Requirement: Terminay actions in the message log
When a live execution of a bot makes a recorded Terminay call, the server SHALL record one action entry in that bot's message log once the tool's handler has finished, whether the call succeeded or failed. The recorded calls SHALL be exactly these, and no others:

- terminals: `open_terminal`, `split_terminal`, `write_terminal`, `run_command`, `close_terminal`, `focus_terminal`, `rename_terminal`, `update_terminal`, `move_terminal_to_project`, `run_macro`, `cancel_macro`;
- tabs, folders and files: `focus_tab`, `move_tab`, `resize_pane`, `arrange_tabs`, `close_tab`, `focus_home`, `select_folder`, `create_folder`, `rename_folder`, `delete_folder`, `reorder_folders`, `move_tab_to_folder`, `open_file`, `open_desktop`;
- projects and windows: `create_project`, `update_project`, `move_project`, `close_project`, `focus_project`, `open_workspace_window`, `rename_workspace_window`, `close_workspace_window`;
- workflows: `create_workflow`, `update_workflow`, `delete_workflow`, `update_workflow_step`, `set_workflow_title`, `create_workflow_template`, `update_workflow_template`, `delete_workflow_template`;
- automations: `create_automation`, `update_automation`, `delete_automation`, `set_automation_enabled`, `run_automation`, `stop_automation_run`, `remove_automation_run`, `prune_automation_runs`, `dismiss_missed_runs`;
- settings: `update_settings`, `save_shell_profile`, `delete_shell_profile`, `reorder_shell_profiles`, `set_default_shell_profile`;
- the bot's runtime trigger tools `triggers_create`, `triggers_update`, `triggers_delete`, `triggers_enable` and `triggers_run`.

The only other action entry SHALL be the Remembered entry, which the server records when it adds a line to the bot's memory index (see Remembered entries).

A call refused before its operation is dispatched, because the capability is invalid, revoked or names no execution of that bot, SHALL NOT be recorded. An action whose message log was cleared while the call ran SHALL NOT be recorded.

#### Scenario: Bot creates a project
- **WHEN** an execution of a bot with Terminay MCP access calls `create_project` named "api" and it succeeds
- **THEN** the bot's log gains one action entry reading Created the project “api”, with outcome done and the new project as its link target

#### Scenario: Read calls are not recorded
- **WHEN** an execution calls `list_terminals`, `read_terminal`, `get_workflow` and `wait_for_idle`
- **THEN** the bot's log gains no entry

#### Scenario: Failed call
- **WHEN** an execution calls `create_automation` while Full Automation Management is Never Allow
- **THEN** the bot's log gains one action entry with outcome failed and a reason naming the permission refusal

#### Scenario: Bot creates a trigger
- **WHEN** an execution creates a trigger through its runtime trigger tools
- **THEN** the bot's log gains one action entry with that trigger as its link target

#### Scenario: Revoked capability
- **WHEN** a bot's Terminay MCP access is turned off and its running execution's next Terminay MCP call fails as revoked
- **THEN** the bot's log gains no entry for that call

#### Scenario: Chat cleared during a call
- **WHEN** the user clears a bot's chat while one of its `run_command` calls is still running
- **THEN** the cleared log gains no entry for that call

#### Scenario: Bot titles a workflow

- **WHEN** an execution calls `set_workflow_title` with "#35 Login rate limiter lockout" for a terminal and it succeeds
- **THEN** the bot's log gains one action entry that quotes that title, names the terminal, and links to it


#### Scenario: Bot opens the server desktop

- **WHEN** an execution calls `open_desktop` and it succeeds
- **THEN** the bot's log gains one action entry saying it opened the server desktop

#### Scenario: Bot deletes a workflow by its id

- **WHEN** an execution calls `delete_workflow` with a workflow id and no terminal and it succeeds
- **THEN** the bot's log gains one action entry reading Deleted a workflow, which names no terminal and links to nothing
