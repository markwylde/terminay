## ADDED Requirements

### Requirement: Workflow MCP tools reach any workflow by its id

`get_workflow`, `update_workflow`, `update_workflow_step`, `set_workflow_title` and `delete_workflow`, given a workflow id and no terminal, SHALL act on that workflow whether a terminal or a bot owns it, and whether it is open or ended. Reading or changing one that could not be restored SHALL fail with `no_workflow`. `list_workflows` with `all` SHALL list every workflow the caller reaches, open and ended, oldest first, in pages that hold at most 50 and fit the response limit, each with its owner, when it ended if it has, and whether it can be read, and SHALL say where the next page starts. Giving `all` together with a terminal, or an offset without `all`, SHALL fail with `bad_request`. A caller with workspace reach SHALL reach every workflow on its server. A caller with project reach SHALL reach only those of terminals that are in its project now. A workflow outside the caller's reach SHALL NOT be listed, and naming it SHALL fail with `no_workflow`, exactly as one that does not exist. `delete_workflow` SHALL also delete a workflow that could not be restored. `create_workflow` SHALL need a running terminal. Permission and approval SHALL be those of the tool. An approval SHALL name the workflow and its owner, and SHALL NOT be asked for a workflow the caller does not reach.

#### Scenario: Clearing up after a terminal
- **WHEN** a bot with Terminay MCP access lists workflows without a terminal, and one belongs to a terminal whose session has ended
- **THEN** the list holds it, marked ended, and the bot can read it, change its title and delete it by its id

#### Scenario: A bot's workflow
- **WHEN** a caller with workspace reach deletes a workflow owned by a bot by its id
- **THEN** the workflow is deleted

#### Scenario: Project reach
- **WHEN** an agent with project reach gives the id of a workflow owned by a bot, or by a terminal in another project
- **THEN** the call fails with `no_workflow`, the workflow is unchanged, and `list_workflows` with `all` does not hold it

#### Scenario: Asking about a workflow out of reach
- **WHEN** Full terminal management is Ask permission and an agent with project reach deletes a workflow of another project by its id
- **THEN** the call fails with `no_workflow` and the user is asked nothing

#### Scenario: A terminal that moved
- **WHEN** a terminal with a workflow moves from project A to project B
- **THEN** a caller with reach of project B reaches the workflow, and one with reach of project A does not

#### Scenario: A named terminal and another's workflow
- **WHEN** an agent gives a terminal and the id of a workflow that is not one of its open workflows
- **THEN** the call fails with `no_workflow`

#### Scenario: More than a page
- **WHEN** a bot lists workflows and there are 60
- **THEN** it receives 50 and where the next page starts, and the next page holds the other 10

#### Scenario: A workflow that could not be restored
- **WHEN** a bot deletes, by its id, a workflow that could not be restored
- **THEN** it is no longer listed

## MODIFIED Requirements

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

### Requirement: Workflow tools for chats

The workflow tools SHALL NOT need a calling terminal, and SHALL be reported available to a chat capability under the same reach rules as to a terminal capability of the same scope. A chat SHALL name a terminal or a workflow id explicitly, and a call from a chat with neither SHALL fail with `bad_request` and change nothing, except `list_workflows`, which SHALL then list every workflow the chat reaches. The same SHALL hold for a bot.

#### Scenario: Project chat reads a terminal's workflow

- **WHEN** a chat with project reach calls `get_workflow` with a terminal in its project
- **THEN** it receives that terminal's workflow

#### Scenario: Chat omits the terminal

- **WHEN** a chat calls `update_workflow_step` without a terminal or a workflow id
- **THEN** the call fails with `bad_request` and no step changes

### Requirement: Templates and workflows are distinct on the MCP surface

Every tool that acts on workflow templates SHALL carry `workflow_template` in its name, and no tool that acts on a workflow SHALL. Each such tool's description SHALL state which it acts on: a **workflow template**, the reusable definition in Settings > Workflows, or a **workflow**, the one checklist instance owned by a single terminal or bot. No template tool SHALL change a workflow, and no workflow tool SHALL change a template.

#### Scenario: Updating a workflow step leaves its template alone

- **WHEN** an agent sets a step of a workflow started from template T to done
- **THEN** template T is unchanged and has no status

#### Scenario: Tool descriptions

- **WHEN** an agent lists the Terminay MCP tools
- **THEN** the descriptions of `create_workflow` and `create_workflow_template` each state whether it attaches a workflow to a terminal or saves a reusable template
