## RENAMED Requirements

- FROM: `### Requirement: A workflow belongs to one terminal session`
- TO: `### Requirement: A workflow is a record with one owner`
- FROM: `### Requirement: Workflow lifetime follows its session`
- TO: `### Requirement: A terminal's workflow is open while its session is`

## ADDED Requirements

### Requirement: Launching adds a workflow

Choosing a template SHALL add its workflow to the active terminal without asking, whether or not the terminal has an unfinished one, and SHALL leave the others unchanged. A launch request MAY name a workflow of that terminal to replace, which SHALL be deleted once the new one is stored; a launch that names one the terminal does not have SHALL be refused with `no_workflow` and change nothing.

#### Scenario: Launching beside an unfinished workflow

- **WHEN** a terminal has an unfinished workflow and the user chooses a template
- **THEN** no question is asked, the terminal has both, and the new one is open in the panel

#### Scenario: Replacing a named workflow

- **WHEN** a launch names the terminal's workflow W1 to replace
- **THEN** the terminal has the new workflow and W1 can no longer be read

## MODIFIED Requirements

### Requirement: A workflow is a record with one owner

A workflow SHALL be a server-owned record with its own id, owned by exactly one terminal session or one bot (see workflow-owners). A workflow SHALL hold a name, an optional title, an opening prompt, and an ordered list of steps, each with a stable id, a title, a prompt, an optional icon, a dependency list, a status, an optional note, and the times it started and ended. A workflow created from a template SHALL hold a copy of the template's steps at launch, and later edits to the template SHALL NOT change it. A terminal's workflow SHALL follow its terminal when the terminal moves between projects.

#### Scenario: Editing a template after launch

- **WHEN** a user launches a template, then renames one of its steps in Settings and saves
- **THEN** the running workflow keeps the original step title

#### Scenario: Terminal moved to another project

- **WHEN** a terminal with a workflow is moved to another project
- **THEN** its workflow panel appears with it in the new project

### Requirement: A terminal's workflow is open while its session is

A terminal's workflow SHALL be open as long as its terminal session. After held terminal sessions are reattached on server start, the server SHALL restore the workflows of every terminal in the workspace and mark ended those of terminal sessions that are not running. A server shutdown that leaves sessions running in the session holder SHALL keep their workflows. The end of a terminal's session SHALL end its workflows, and closing the terminal SHALL delete them (see workflow-owners). A user SHALL be able to remove a terminal's workflow from the panel, which deletes that workflow without affecting the terminal or its other workflows.

#### Scenario: Server restart with the terminal still running

- **WHEN** the server restarts while a terminal whose workflow has four steps done keeps running in the session holder
- **THEN** the terminal's workflow panel shows the same four steps done, the same notes, and the same running step

#### Scenario: Terminal closed

- **WHEN** a user closes a terminal that has a workflow
- **THEN** the workflow is deleted, and after a server restart it is on no terminal and cannot be read by its id

#### Scenario: Removing a workflow

- **WHEN** a user chooses to remove the workflow from a terminal's panel
- **THEN** the panel disappears, the terminal fills the pane, and the terminal keeps running

### Requirement: Workflow records are durable canonical state

A workflow SHALL be persisted as canonical state under the server's data root in one file per workflow, stored under its owner's identity. Each change SHALL be a single durable replacement of that file keeping the previous committed copy. Replacing one workflow with another SHALL write the new one before the old one is deleted, so that an owner never loses a workflow without its replacement. A change SHALL be acknowledged to its caller, and published to clients, only after it is durably written. A change whose write fails SHALL leave the workflow as it was and SHALL fail the request that made it. A client protocol command whose write the server's storage refused SHALL fail with that server storage failure; every other failed write, and every failed write requested through an MCP tool, SHALL fail with `internal`. On restore, a workflow file that cannot be read, parsed, or validated SHALL be set aside with a corrupt marker and the previous committed copy used. When neither copy is valid, the owner the file is stored under SHALL show that a workflow could not be restored and offer to remove it, that state SHALL persist across restarts until the user removes it, and the server SHALL NOT invent steps or statuses.

#### Scenario: Acknowledged update survives a crash

- **WHEN** `update_workflow_step` returns success and the server process is killed immediately afterwards while the session keeps running
- **THEN** the restarted server shows that step with the reported status

#### Scenario: Failed write

- **WHEN** an MCP tool's step update cannot be written
- **THEN** the call fails with `internal` and the step keeps its earlier status

#### Scenario: Corrupt workflow file

- **WHEN** the server restarts and a running terminal's workflow file is corrupt but its previous copy is valid
- **THEN** the corrupt file is set aside and the panel shows the workflow from the previous copy

#### Scenario: No valid copy

- **WHEN** two held terminals have workflows and both copies of only the first terminal's file are unreadable on restart
- **THEN** only the first terminal's panel says its workflow could not be restored and offers to remove it, the second terminal's workflow is restored, and the first still shows that state after another restart

#### Scenario: Crash while replacing

- **WHEN** the server is killed at any point while replacing a terminal's workflow W1 with W2
- **THEN** after restart that terminal has W1, W2, or both

#### Scenario: Client write refused by storage

- **WHEN** a client's workflow command cannot be written because the disk is full
- **THEN** the command fails with reason `storage_full`, the workflow is unchanged and no workflow change is published

### Requirement: Launch text

Launching SHALL add a workflow to the terminal from the template with every step `not_started`, then type the launch text into the terminal and submit it once. The launch text SHALL be `/goal `, followed by the template's opening prompt, followed by a fixed instruction: call `get_workflow`; when the workflow has no title, call `set_workflow_title` with a short title naming the task; start a step only once every step in its `after` list is done or skipped; steps that are ready at the same time may be worked at the same time; set each step to `running` before starting it, follow its prompt, and set it to `done` with a one-line note, `failed` with the reason, or `needs_input` when it needs the user; set a step it has been told to drop, or that does not apply, to `skipped` with a one-line reason; and continue until every step is done or skipped. When the terminal has more than one unfinished workflow, the instruction SHALL name the new workflow's id and tell the agent to pass it. The launch text SHALL be bounded to 16 KiB, and a launch over the bound SHALL be refused before anything changes.

Typing SHALL write the text as one line, with each line break or tab, and the whitespace around it, replaced by a single space. It SHALL write that line without bracketed-paste markers, whether or not the terminal has enabled bracketed paste, in chunks of at most 128 characters with a pause of about 10 ms between chunks, so a program that reads its own keyboard, such as Claude Code, receives typed keys and not a paste. The Enter that submits the text SHALL be written on its own, about 50 ms after the last chunk, never in the same write as text. Typing SHALL stop, without writing the rest of the text or the Enter, when the launch or resume request is cancelled or a write fails. The workflow template editor's launch preview SHALL show the same one-line text.

#### Scenario: Launching a template

- **WHEN** the user opens the Command Bar on a terminal running an agent and chooses `openspec:standard-flow`
- **THEN** the terminal's workflow panel shows the template's ten steps not started, and the launch text is typed into that terminal and submitted once

#### Scenario: Claude Code runs the goal

- **WHEN** a workflow is launched into a terminal running Claude Code, and its launch text is longer than 1 KB
- **THEN** Claude Code receives the text as typed keys, not as pasted text, and runs `/goal` with it

#### Scenario: Typed, never pasted

- **WHEN** a workflow is launched into a terminal whose program has enabled bracketed paste
- **THEN** no bracketed-paste marker is written, no write before the Enter carries more than 128 characters or a line break, and the Enter arrives in a write of its own after a pause

#### Scenario: Launching beside another workflow

- **WHEN** a template is launched on a terminal that already has an unfinished workflow
- **THEN** the launch text names the new workflow's id, and the other workflow is unchanged

#### Scenario: Launch cancelled while typing

- **WHEN** the launch request is cancelled after some chunks of the launch text are written
- **THEN** no further chunk and no Enter is written, and a later launch or resume on that terminal types normally

#### Scenario: A multi-line opening prompt

- **WHEN** a template whose opening prompt has two paragraphs is launched
- **THEN** both paragraphs are typed on one line, separated by a space, and the text is submitted once

#### Scenario: Oversized launch text

- **WHEN** a template's opening prompt makes its launch text longer than 16 KiB
- **THEN** the launch is refused, no workflow is attached, and nothing is written to the terminal

#### Scenario: The instruction names skipping

- **WHEN** a template is launched
- **THEN** the launch text tells the agent to set a step it is told to drop to `skipped` with a reason, and to continue until every step is done or skipped

#### Scenario: The instruction names dependencies

- **WHEN** a template is launched
- **THEN** the launch text tells the agent to start a step only once every step in its `after` list is done or skipped, and that ready steps may be worked at the same time

#### Scenario: The instruction asks for a title

- **WHEN** a template is launched
- **THEN** the launch text tells the agent to give the workflow a short title naming the task with `set_workflow_title`, passing the workflow's id, when it has none

### Requirement: Resuming a workflow

The Command Bar SHALL list **Resume workflow** for each unfinished workflow of the active terminal, with the workflow's title, or its name when it has none, newest first and above every other workflow entry. Choosing it SHALL type the resume text into that terminal and submit it once, as launching does, and SHALL change no step. When the terminal has more than one unfinished workflow, the resume text SHALL name the chosen workflow's id. The resume text SHALL be `/goal `, followed by the workflow's opening prompt, followed by a fixed instruction to call `get_workflow`, treat it as the source of truth, give it a title with `set_workflow_title` when it has none, continue every active step and then every other step that is not done or skipped as its dependencies allow, starting from the resume point, with ready steps worked at the same time when possible, and set a step that does not apply to `skipped` with a one-line reason.

#### Scenario: Agent session restarted mid-run

- **WHEN** a workflow has steps 1 to 4 done and step 5 running, the user starts a new agent session in the terminal, and chooses Resume workflow
- **THEN** the resume text is typed and submitted, and steps 1 to 5 keep their status

#### Scenario: Resume is typed, never pasted

- **WHEN** the user chooses Resume workflow on a terminal whose program has enabled bracketed paste
- **THEN** the resume text is typed as one line in chunks of at most 128 characters with no bracketed-paste marker, and the Enter arrives in a write of its own

#### Scenario: Finished workflow

- **WHEN** every step of the active terminal's workflow is done
- **THEN** the Command Bar does not list Resume workflow

### Requirement: Workflow MCP tools

Terminay SHALL expose `list_workflows`, `create_workflow`, `get_workflow`, `update_workflow`, `update_workflow_step`, `set_workflow_title`, and `delete_workflow`. Each SHALL take an optional terminal and, without a terminal or a workflow id, act on the calling terminal's workflows. A given terminal SHALL be resolved within the caller's reach, and one outside it SHALL fail with `terminal_not_found`. `get_workflow` and `update_workflow_step` SHALL take an optional workflow id; `update_workflow`, `set_workflow_title` and `delete_workflow` SHALL require one. A workflow id given without a terminal SHALL name that workflow whoever owns it, as the requirement on reaching a workflow by its id sets out. With a terminal, an id that names no open workflow of that terminal SHALL fail with `no_workflow`. A step SHALL be addressed only by its id, never by its title or position.

- `list_workflows` returns the open workflows of the terminal, or with `all` every workflow the caller reaches, oldest first, each with its id, name, title, steps done and in total, whether it is unfinished, its current steps' titles and statuses, and its pull request.
- `create_workflow` takes either a `template_id`, or a name, an optional opening prompt, and one to 50 steps each with a title, a prompt, an optional icon, an optional `id`, and an optional `after`, under the workflow size bounds. A step's `after` SHALL name earlier steps of the same request by the `id` given to them; the server SHALL assign every step a new id and map `after` to the new ids. It also takes, with either form, an optional `title`, an optional pull request address and an optional `replace_workflow_id`. It adds a new workflow to the terminal with every step `not_started` and returns the workflow with its id and step ids. With a `template_id`, the workflow SHALL be a copy of that template's name, opening prompt, steps, and dependencies, recording the template it came from, with new workflow and step ids. A call that gives both a `template_id` and a name, opening prompt, or steps SHALL fail with `bad_request`. A call whose `after` names an id given to no earlier step of the request, or whose given ids repeat, SHALL fail with `bad_request` naming the step. An unknown `template_id` SHALL fail with `template_not_found`. It SHALL delete the workflow `replace_workflow_id` names once the new one is stored, and SHALL fail with `no_workflow` when the terminal has no such workflow. Every refusal SHALL change nothing.
- `get_workflow` returns the terminal's workflow: its id, name, title, opening prompt, resume point, ready step ids, every step's id, title, prompt, icon, `after`, status, note, and times, and the id of the template it was copied from, or none. With one and no terminal it returns that workflow, with its owner and when it ended if it has. Without a workflow id it returns the terminal's only unfinished workflow, or its newest when all are finished, and SHALL fail with `bad_request`, naming the ids and titles, when several are unfinished. It SHALL fail with `no_workflow` when the terminal has none.
- `update_workflow` changes any of a workflow's name, title, pull request address and steps, leaving what it is not given unchanged. Steps given with an id the workflow has keep their status, note and times.
- `delete_workflow` deletes a workflow.
- `update_workflow_step` takes a step id, a status, and an optional note, and applies the step status and time rules to the workflow that has that step. An unknown step id SHALL fail with `step_not_found` and change nothing.
- `set_workflow_title` takes a workflow id and a title, and replaces that workflow's title; a title that is empty once trimmed clears it. It returns the workflow, and SHALL fail with `no_workflow` and change nothing when the id names no workflow the caller reaches or one that could not be restored.

#### Scenario: Agent creates its own workflow

- **WHEN** an agent in a terminal calls `create_workflow` with five steps and no terminal
- **THEN** the calling terminal shows a workflow panel with five steps not started, and the result carries the workflow id and the five step ids

#### Scenario: Agent creates a workflow with parallel steps

- **WHEN** an agent calls `create_workflow` with steps given the ids "a", "b", and "c", where "b" and "c" each have `after` ["a"]
- **THEN** the result's steps have server-assigned ids, the second and third steps' `after` each name the first step's new id, and the panel shows the second and third steps in a bracket

#### Scenario: Agent names a step that is not in the request

- **WHEN** an agent calls `create_workflow` with a step whose `after` names "z" and no step is given the id "z"
- **THEN** the call fails with `bad_request` naming that step and no workflow is attached

#### Scenario: Agent starts a workflow from a template

- **WHEN** an agent calls `create_workflow` with the id of a template that has four steps
- **THEN** the calling terminal shows a workflow panel with the template's name and its four step titles not started, the result carries step ids that differ from the template's step ids, and nothing is written to the terminal

#### Scenario: Template edited after an agent started it

- **WHEN** an agent starts a workflow from a template and the template's first step is then renamed
- **THEN** the terminal's workflow keeps the original title

#### Scenario: Template id together with steps

- **WHEN** an agent calls `create_workflow` with a `template_id` and a list of steps
- **THEN** the call fails with `bad_request` and no workflow is attached

#### Scenario: Unknown template

- **WHEN** an agent calls `create_workflow` with a `template_id` that names no template on its server
- **THEN** the call fails with `template_not_found` and the terminal's workflow is unchanged

#### Scenario: Reading back after a restart

- **WHEN** an agent whose session was restarted calls `get_workflow`
- **THEN** it receives every step's prompt, status, and `after`, the resume point, and the ready step ids

#### Scenario: Unknown step id

- **WHEN** an agent calls `update_workflow_step` with an id that is not in the workflow
- **THEN** the call fails with `step_not_found` and no step changes

#### Scenario: Terminal outside the caller's reach

- **WHEN** an agent in a project terminal calls `get_workflow` with a terminal in another project
- **THEN** the call fails with `terminal_not_found`

#### Scenario: Creating beside an unfinished workflow

- **WHEN** an agent calls `create_workflow` on a terminal whose workflow is unfinished
- **THEN** the terminal has both, and the first is unchanged

#### Scenario: Reading without an id when several are unfinished

- **WHEN** an agent whose terminal has two unfinished workflows calls `get_workflow` without a workflow id
- **THEN** the call fails with `bad_request` naming both ids and titles

#### Scenario: Reporting without a workflow id

- **WHEN** an agent whose terminal has two unfinished workflows calls `update_workflow_step` with only a step id and a status
- **THEN** the workflow holding that step is updated and the other is unchanged

#### Scenario: Deleting a workflow

- **WHEN** an agent calls `delete_workflow` with the id of one of its terminal's two workflows
- **THEN** the terminal shows only the other, and reading the deleted one fails with `no_workflow`

#### Scenario: Agent titles its workflow

- **WHEN** an agent in a terminal with a workflow calls `set_workflow_title` with that workflow's id, "#42 Security headers", and no terminal
- **THEN** the result carries that title, every client shows it, and no step, name, or terminal title changes

#### Scenario: Clearing a title

- **WHEN** an agent calls `set_workflow_title` with its workflow's id and a title of only spaces
- **THEN** the workflow has no title

#### Scenario: Titling a workflow that was replaced

- **WHEN** an agent calls `set_workflow_title` with the id of a workflow that has since been replaced
- **THEN** the call fails with `no_workflow` and no workflow's title changes

#### Scenario: Titling without a workflow

- **WHEN** an agent calls `set_workflow_title` on a terminal that has no workflow
- **THEN** the call fails with `no_workflow`

### Requirement: Workflow errors reach the agent intact

`no_workflow`, `step_not_found`, `step_blocked`, and `template_not_found` SHALL be MCP error codes returned through the control endpoint and the stdio adapter unchanged, never mapped to `internal` or another code. `step_blocked` SHALL carry the ids of the steps that are not settled, and `template_not_found` SHALL carry the template id it was given.

#### Scenario: Active step reported through stdio

- **WHEN** an agent's `update_workflow_step` call through the stdio adapter is refused because the step waits on step 5, which is running
- **THEN** the agent receives `step_blocked` with step 5's id

#### Scenario: Missing template reported through stdio

- **WHEN** an agent's `delete_workflow_template` call through the stdio adapter names a template that does not exist
- **THEN** the agent receives `template_not_found` with that id

### Requirement: The title leads wherever a terminal's workflow is named

Where a terminal's own workflow surfaces name its workflow (the expanded panel and its overlay, the list of several workflows, the rail, the expanded drawer, the strip's tooltip, the removal confirmation, and the Command Bar's Resume workflow entry) they SHALL use the workflow's title, or its name when it has no title. The expanded panel and drawer SHALL also show the name, less prominently, when the workflow has a title that differs from it. The Resume workflow entry SHALL be found by either.

#### Scenario: Titled workflow in the panel

- **WHEN** a workflow named "Bot Triggered OpenSpec Workflow" has the title "#35 Login rate limiter lockout" and its panel is expanded
- **THEN** the panel shows "#35 Login rate limiter lockout" as its heading and "Bot Triggered OpenSpec Workflow" in smaller, dimmer text

#### Scenario: Untitled workflow in the panel

- **WHEN** that workflow has no title
- **THEN** the panel shows "Bot Triggered OpenSpec Workflow" as its heading, once

#### Scenario: Title set while the panel is shown

- **WHEN** an agent sets the title while the panel, rail, or drawer is shown
- **THEN** it shows the new title without the user doing anything

#### Scenario: Title equal to the name

- **WHEN** a workflow's title equals its name
- **THEN** the panel and drawer show it once

#### Scenario: Title cleared while shown

- **WHEN** an agent clears the title while the panel is shown
- **THEN** the panel's heading becomes the workflow's name

#### Scenario: Finding Resume workflow

- **WHEN** the user types part of an unfinished workflow's title, or part of its name, in the Command Bar
- **THEN** Resume workflow is listed

## REMOVED Requirements

### Requirement: Replacing an unfinished workflow is confirmed for that workflow

**Reason**: A terminal can hold several workflows, so launching one takes nothing away.

**Migration**: None: launching no longer asks. See "Launching adds a workflow".
