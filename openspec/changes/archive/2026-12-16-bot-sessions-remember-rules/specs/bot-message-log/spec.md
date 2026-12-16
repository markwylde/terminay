## MODIFIED Requirements

### Requirement: Remembered entries

When the server appends a line to a bot's memory index for a remember execution (see terminay-bots, Remembering rules), it SHALL record one action entry in that bot's message log. The entry SHALL be linked to the remember execution, SHALL have the tool name `remember`, the outcome done, and the bot's memory index as its link target. Its description SHALL be `Remembered: ` followed by the line that was appended, after the line has been redacted and cut to fit the 512-byte description limit. The server SHALL record at most one Remembered entry per remember execution, in the order and with the recovery that terminay-bots' Recording a remembered rule completes once sets out. It SHALL record no entry when nothing was appended, no entry when the log was cleared after the rule was marked, and no failed Remembered entry. A Remembered entry SHALL be an action entry in every other respect: it raises no notification, is not unread, starts no execution, cannot be edited or deleted alone, folds like any other action entry, and is left out of briefings. Removing or editing the line in the memory index SHALL NOT change the entry.

#### Scenario: Rule recorded
- **WHEN** a remember execution's line is appended to the index while the user's Chat is open
- **THEN** a row reading Remembered: followed by that line appears without reloading, with an Open memories link, and no notification is raised

#### Scenario: Nothing recorded
- **WHEN** a remember execution answers NONE, fails, or answers a line the index already holds
- **THEN** the bot's log gains no entry

#### Scenario: Secret in a rule
- **WHEN** the recorded line contains a value Terminay injected into the bot as a secret
- **THEN** both the index line and the Remembered entry show that value redacted

#### Scenario: Restart completes a missing entry
- **WHEN** the server stops after a remember line was appended and before its entry was recorded
- **THEN** after restart the bot's log holds exactly one Remembered entry for that remember execution

### Requirement: Bounded context and paginated tools

Execution briefings SHALL contain bot instructions, trigger identity/content, bounded recent message excerpts, message counts, the number of other active executions (running or waiting on the user) with bounded summaries of them, the number of queued executions, and the bot's recent failures. MCP list/search tools SHALL default to 10 items, cap at 25 items and 8 KiB of response data, and return opaque scope-bound cursors and explicit truncation. Message bodies, execution transcripts and attachments SHALL NOT be expanded by list tools. Detail reads SHALL support bounded continuation. Snapshot pagination SHALL not duplicate records when new messages arrive.

A briefing's context data SHALL be at most 12 KiB of JSON. Its recent messages SHALL be up to the 8 newest top-level messages, each with its author and creation time. A user-authored message SHALL carry an excerpt of up to 1 KiB and a bot post an excerpt of up to 256 bytes, both cut on UTF-8 boundaries, and each excerpt SHALL give the message's full size. The briefing SHALL give the server's current time and these counts of the bot's messages, leaving action entries out: the total, how many were posted in the last hour, and how many in the last day. It SHALL say how many recent messages it shows out of how many top-level messages there are.

A briefing SHALL close by telling the agent not to infer completion from an old execution or replay old actions from message history, and that before acting or asking the user anything it must check whether the chat already covers it, because earlier messages may hold rules that still apply, and asking something the chat already answers is a failure. A briefing SHALL NOT tell the agent to avoid reading older context.

What a session starts with about its chat and memory SHALL be bounded by the 12 KiB briefing context, the 16 KiB of pinned memories and the memory index's 200 lines or 25 KB.

#### Scenario: Large history
- **WHEN** an execution starts with thousands of messages and long bodies
- **THEN** it receives a bounded briefing and uses cursors or explicit detail reads for more context

#### Scenario: Cursor misuse
- **WHEN** a cursor is invalid or belongs to another bot, query, revision or snapshot
- **THEN** the request is refused without revealing that other scope

#### Scenario: Other executions are running
- **WHEN** an execution starts while one other execution of the same bot is running
- **THEN** its briefing states that one other execution is active, summarises it, and asks the agent to decide whether to stop it, steer it, replace it or leave it running

#### Scenario: Queued work is not counted as active
- **WHEN** an execution starts while two executions are running, one is revoked and ending, and six are queued
- **THEN** its briefing reports two active executions, summarises only those two, and reports six queued executions

#### Scenario: A long user message is not cut short
- **WHEN** an execution starts after the user posted a 700-byte message whose last words state a rule, followed by three bot posts
- **THEN** the briefing's excerpt of that user message holds all 700 bytes, and each bot post's excerpt is at most 256 bytes

#### Scenario: Counts and coverage
- **WHEN** an execution starts for a bot with 162 top-level messages, 12 of them from the last hour and 40 from the last day, and 300 action entries
- **THEN** the briefing gives a total of 162, 12 in the last hour and 40 in the last day, gives the current server time, and says it shows 8 of 162 messages

#### Scenario: Closing guidance
- **WHEN** any execution's briefing is built
- **THEN** it ends by saying to check whether the chat already covers something before acting or asking the user, that asking something the chat already answers is a failure, and it does not say to fetch older context only when needed

### Requirement: Briefings report recent failures

A briefing SHALL list up to 5 of the bot's executions, other than remember executions, that ended as failed or timed out in the last 24 hours. Each entry SHALL give the execution's compact origin and its failure reason cut to 256 bytes. When the execution had a startup failure, the entry SHALL also give its stage, whether it was temporary, and how many attempts were made. When the execution reported an outcome, the entry SHALL give its disposition. The briefing SHALL also list up to 5 of the bot's triggers whose condition health is failed or blocked, or that are waiting for the user. Each such trigger SHALL have its health error or blocker reason cut to 256 bytes. The briefing SHALL tell the agent that a temporary startup failure is usually outside its control and needs no action unless it keeps recurring.

#### Scenario: Briefing after failures
- **WHEN** a chat execution starts an hour after a trigger execution failed and while that trigger's condition check is failing
- **THEN** its briefing lists the failed execution with its reason and the trigger with its health error

#### Scenario: Briefing after an overloaded host
- **WHEN** an execution starts after a trigger execution failed four temporary startup attempts at the adapter check
- **THEN** its briefing lists that execution as a temporary startup failure at the adapter check with four attempts

#### Scenario: Briefing while a trigger waits for the user
- **WHEN** an execution starts while one of the bot's triggers is waiting for the user
- **THEN** its briefing lists that trigger with its blocker reason

#### Scenario: Failed remember pass is not a recent failure
- **WHEN** an execution starts ten minutes after a remember execution of the same bot timed out
- **THEN** its briefing's recent failures do not list the remember execution

### Requirement: Briefings trim in a fixed order

When a briefing exceeds its budget, it SHALL drop entries in this order until it fits: the thread's latest replies, then the root excerpt cut to 256 bytes, then the oldest recent messages until 4 remain, then user-message excerpts cut to 256 bytes, oldest first, then the oldest recent messages until 1 remains, then unhealthy triggers, then waiting triggers, then failed executions, then other active executions. Trigger identity and content, the thread's root ID, the message counts and the statement of how many messages are shown SHALL always be kept, and that statement SHALL count the messages that remain.

#### Scenario: Worst-case failure text
- **WHEN** ten failed executions and ten failing triggers all have 1 KiB reasons of multibyte and JSON-escaped characters
- **THEN** the briefing stays within its budget and lists at most five of each, cut on UTF-8 boundaries

#### Scenario: Thread context trims first
- **WHEN** a reply execution starts in a thread whose latest replies and root are long, with ten long recent messages
- **THEN** the briefing drops the thread's latest replies and cuts the root excerpt before dropping any recent message, and keeps the root ID

#### Scenario: Older messages go before user excerpts are cut
- **WHEN** a briefing is over budget with 8 recent user messages of 1 KiB each and no thread
- **THEN** it drops the oldest recent messages until 4 remain before cutting any user excerpt to 256 bytes, and states how many messages it still shows

### Requirement: Terminay actions in the message log

When a live execution of a bot makes a recorded Terminay call, the server SHALL record one action entry in that bot's message log once the tool's handler has finished, whether the call succeeded or failed. The recorded calls SHALL be exactly these, and no others:

- terminals: `open_terminal`, `split_terminal`, `write_terminal`, `run_command`, `close_terminal`, `focus_terminal`, `rename_terminal`, `update_terminal`, `move_terminal_to_project`, `run_macro`, `cancel_macro`;
- tabs, folders and files: `focus_tab`, `move_tab`, `resize_pane`, `arrange_tabs`, `close_tab`, `focus_home`, `select_folder`, `create_folder`, `rename_folder`, `delete_folder`, `reorder_folders`, `move_tab_to_folder`, `open_file`;
- projects and windows: `create_project`, `update_project`, `move_project`, `close_project`, `focus_project`, `open_workspace_window`, `rename_workspace_window`, `close_workspace_window`;
- workflows: `create_workflow`, `update_workflow_step`, `set_workflow_title`, `create_workflow_template`, `update_workflow_template`, `delete_workflow_template`;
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

### Requirement: Action entry content

An action entry SHALL be authored by the bot, linked to its execution, and SHALL carry the tool's name, a description in Terminay's own words, its outcome, a failure reason for a failed call, a count, and a link target when the call created or addressed one. The description SHALL be in the past tense when the call was done and SHALL start "Couldn't" when it failed. The description and reason SHALL be redacted like the bot's own posts before they are cut and stored; when redaction fails, nothing SHALL be recorded. The description SHALL be at most 512 bytes and SHALL name terminals and projects by their display names. It SHALL quote only what the agent asked for, cut to 80 characters for a command and 60 for a name, and SHALL NEVER contain terminal output, setting values, file contents or a tool's result. The reason SHALL be at most 200 bytes, taken from the error code and message the tool returned. A Remembered entry is the one exception to what a description may quote: it quotes the line the server added to the memory index, as Remembered entries specifies.

#### Scenario: Run command describes the command, not its output
- **WHEN** an execution calls `run_command` with `npm test` in the terminal titled "api"
- **THEN** the action entry reads Ran `npm test` in the terminal “api”, links to that terminal, and contains none of the command's output

#### Scenario: Secret in a command
- **WHEN** an execution runs a command containing a value Terminay injected into the bot as a secret
- **THEN** the action entry shows that value redacted

### Requirement: Action link targets

A link target SHALL name a project, a terminal with its project, a terminal's workflow, an automation, a workflow template, one of the bot's own triggers, Settings, or the bot's memory index, by server ID. The server SHALL resolve it from the terminal or project the call addressed and from the call's result, never from the bot's text; a Remembered entry's target SHALL always be the memory index of the bot whose log holds it. A terminal target SHALL name the terminal by its session and by the project it is in once the call has finished. A call that closed or deleted its target, or that failed without addressing an existing one, SHALL carry no link target.

#### Scenario: Moved terminal
- **WHEN** an execution moves the terminal titled "api" to the project "web"
- **THEN** the action entry links to that terminal in "web"

#### Scenario: Failed trigger change names an unknown trigger
- **WHEN** an execution's `triggers_update` fails because the trigger ID it gave is not one of the bot's triggers
- **THEN** the failed action entry has no link target

#### Scenario: Remembered entry targets the index
- **WHEN** the server records a Remembered entry
- **THEN** its link target is the memory index of the same bot, whatever the recorded line says

### Requirement: Action links

A row with a link target SHALL offer one link named for the kind: Open project, Open terminal, Open workflow, Open automation, Open workflow template, Open triggers, Open settings or Open memories. Activating it SHALL reveal the target on the bot's server through the workspace's existing navigation, the same way choosing it elsewhere in the workspace does. A project or terminal SHALL be revealed as Tabs reveals it, a terminal's workflow by revealing its terminal, an automation in Automations, a workflow template or Settings in Settings, a trigger by bringing the bot's settings tab forward on Triggers, and the memory index by bringing it forward on Memories with the index selected.

When the window holds the inventory the target belongs to (the projects and terminals of the server it shows) and that inventory no longer has the target, activating the link SHALL say so in the row and change nothing else. An automation or workflow template is opened on its own page, which says when it no longer exists. A terminal on a server whose panels the window does not hold SHALL be revealed by revealing its project, as the dashboard does for such a server's agents. When the target lives in Settings and the window shows a different server than the bot's, the row SHALL say it is not available from this window.

#### Scenario: Open the created terminal

- **WHEN** Chat shows a done action row for `open_terminal` and the user activates Open terminal
- **THEN** the workspace reveals that terminal as choosing it in Tabs does

#### Scenario: Target gone

- **WHEN** the user activates Open project on a row whose project has since been closed
- **THEN** the row says the project no longer exists and the view does not change

#### Scenario: Open triggers

- **WHEN** the user activates Open triggers on a row for `triggers_create`
- **THEN** the bot's settings tab comes forward on its Triggers tab

#### Scenario: Open memories

- **WHEN** the user activates Open memories on a Remembered row
- **THEN** the bot's settings tab comes forward on Memories with the memory index selected, where the user can edit or remove the recorded line

### Requirement: Shared resources and admission

Fresh message executions SHALL not wait behind a single per-bot conversation turn. Normal concurrency SHALL be bounded with reserved coordination capacity. Every live execution other than a remember execution SHALL be able to use the shared shell and desktop at the same time as the bot's other live executions; the server SHALL NOT grant exclusive ownership of either. A remember execution SHALL have no shell or desktop access (see terminay-bots, Remember executions stay in the background). Executions SHALL coordinate overlapping work through the runtime coordination tools. The execution briefing SHALL tell the agent that the desktop and browser are shared, that it must not drive them while another active execution is using them, and that it should re-check active executions with the runtime tools before taking the desktop, because the briefing is a startup snapshot. Two executions that start together MAY still race; the server SHALL NOT resolve that race with an exclusive lease. Process groups and credentials SHALL remain execution-scoped; sibling executions share the bot container and are not security-isolated from one another.

#### Scenario: Busy desktop
- **WHEN** an execution is using the desktop and a correction arrives
- **THEN** the correction execution can inspect it and stop, message or replace it, and has shell and desktop access of its own

#### Scenario: Desktop tools through the shell prefix
- **WHEN** an agent launches the desktop or browser MCP server through the bot's shell prefix and calls a tool while its execution is live
- **THEN** the call reaches the desktop, the server it wraps does not inherit the runtime token, and the same call is refused once the execution is revoked

#### Scenario: Briefing warns about the shared desktop
- **WHEN** an execution starts while another execution is active
- **THEN** its briefing warns not to drive the desktop or browser while another active execution uses them and to re-check active executions before doing so

#### Scenario: A refused command does not break later commands
- **WHEN** an execution's shell command is refused and the execution then runs further commands while its capability is live
- **THEN** those later commands run, and none fails because an earlier command stripped its runtime token

#### Scenario: Remember execution cannot use the shell
- **WHEN** a request to run a shell command or desktop tool is made with a remember execution's identity
- **THEN** it is refused, because a remember execution holds no shell or desktop capability
