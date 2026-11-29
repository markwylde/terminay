## ADDED Requirements

### Requirement: A workflow's title names its task

A workflow SHALL hold an optional title: one line of text of at most 120 Unicode characters, counted after surrounding whitespace is trimmed, that says which task this workflow is for. An empty title SHALL mean none. A template SHALL have no title, and a workflow launched from a template SHALL start with none. The title SHALL be set only through `create_workflow` and `set_workflow_title`, SHALL be kept with the workflow as its other canonical state is, and SHALL NOT count toward the serialized size bound. A title that is not text, is over the bound, or holds a line break, tab, or other control character once trimmed SHALL be refused and change nothing. A stored workflow without a title SHALL be read as having none, and one whose title is not text SHALL be recovered as any corrupt workflow file is. Setting the title it already holds SHALL succeed and change nothing. Changing a title SHALL NOT change any step, the workflow's name, or the terminal's title, and SHALL type nothing.

#### Scenario: Titled when created from a template

- **WHEN** an agent calls `create_workflow` with a template's id and the title "#35 Login rate limiter lockout"
- **THEN** the workflow holds that title and the template's name, and the template is unchanged

#### Scenario: Title survives a restart

- **WHEN** a workflow is given a title and the server restarts while its session keeps running
- **THEN** the workflow still holds that title

#### Scenario: Workflow saved without a title

- **WHEN** the server restores a workflow file that has no title
- **THEN** the workflow is restored with its steps and has no title

#### Scenario: Stored title is not text

- **WHEN** the server restores a workflow file whose title is a number and whose previous copy is valid
- **THEN** the workflow is restored from the previous copy

#### Scenario: Largest workflow with a title

- **WHEN** an agent creates a workflow at the serialized size bound with a 120-character title, then calls `get_workflow`
- **THEN** both calls succeed and the title is returned in full

#### Scenario: Title with a line break

- **WHEN** an agent calls `set_workflow_title` with a title holding a line break
- **THEN** the call fails with `bad_request` and the title is unchanged

#### Scenario: Title over the bound

- **WHEN** an agent calls `set_workflow_title` with 121 characters
- **THEN** the call fails with `bad_request` and the title is unchanged

#### Scenario: Title of 120 emoji

- **WHEN** an agent calls `set_workflow_title` with 120 emoji and spaces around them
- **THEN** the title is those 120 emoji

#### Scenario: Title of a replaced workflow

- **WHEN** a titled workflow is replaced by launching a template
- **THEN** the new workflow has no title

#### Scenario: Title containing markup

- **WHEN** an agent sets the title `<img src=x onerror=alert(1)>`
- **THEN** every surface that shows it shows those characters and nothing else happens

### Requirement: Agents are asked to title a workflow

While a workflow is unfinished and has no title, every successful `create_workflow`, `get_workflow`, `update_workflow_step`, and `set_workflow_title` result SHALL carry a `title_hint`, a fixed sentence asking for a short title naming the task through `set_workflow_title`, with an example. A result for a workflow that has a title, or is finished, SHALL NOT carry it. The hint SHALL be fixed text and SHALL NOT contain any workflow, terminal, or template text. The descriptions of `create_workflow` and `set_workflow_title` SHALL ask for a title that names the task and not the routine.

#### Scenario: Bot starts a template without a title

- **WHEN** an agent calls `create_workflow` with only a `template_id`
- **THEN** the result carries `title_hint`

#### Scenario: Agent reports a step on an untitled workflow

- **WHEN** an agent that never received the launch text calls `update_workflow_step` on an untitled, unfinished workflow
- **THEN** the step is updated and the result carries `title_hint`

#### Scenario: Titled workflow

- **WHEN** a workflow has a title and an agent calls `get_workflow`
- **THEN** the result carries the title and no `title_hint`

#### Scenario: Finished workflow

- **WHEN** an agent sets the last step of an untitled workflow to done or skipped
- **THEN** the result carries no `title_hint`

#### Scenario: Reopened workflow

- **WHEN** an agent sets a step of a finished, untitled workflow back to running
- **THEN** the result carries `title_hint`

#### Scenario: Cleared title

- **WHEN** an agent clears the title of an unfinished workflow
- **THEN** the result carries `title_hint`

### Requirement: The title leads wherever a terminal's workflow is named

Where a terminal's own workflow surfaces name its workflow (the expanded panel and its overlay, the rail, the expanded drawer, the strip's tooltip, the removal confirmation, the Command Bar's Resume workflow entry, and the confirmation to replace it) they SHALL use the workflow's title, or its name when it has no title. The expanded panel and drawer SHALL also show the name, less prominently, when the workflow has a title that differs from it. The Resume workflow entry SHALL be found by either.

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

#### Scenario: Replacing a titled workflow

- **WHEN** the user launches a template on a terminal whose unfinished workflow is titled "#35 Login rate limiter lockout"
- **THEN** the confirmation names "#35 Login rate limiter lockout"

## MODIFIED Requirements

### Requirement: A workflow belongs to one terminal session

A workflow SHALL be a server-owned record with its own id, bound to exactly one terminal session. A terminal session SHALL have at most one workflow. A workflow SHALL hold a name, an optional title, an opening prompt, and an ordered list of steps, each with a stable id, a title, a prompt, an optional icon, a dependency list, a status, an optional note, and the times it started and ended. A workflow created from a template SHALL hold a copy of the template's steps at launch, and later edits to the template SHALL NOT change it. A workflow SHALL follow its terminal when the terminal moves between projects, and SHALL be visible only to clients that can see that terminal.

#### Scenario: Editing a template after launch

- **WHEN** a user launches a template, then renames one of its steps in Settings and saves
- **THEN** the running workflow keeps the original step title

#### Scenario: Terminal moved to another project

- **WHEN** a terminal with a workflow is moved to another project
- **THEN** its workflow panel appears with it in the new project

### Requirement: Step note density in the panel

The expanded workflow panel, and its narrow-pane overlay, SHALL offer in its ⋯ workflow options menu a choice that shows step notes **Full**, cut to **2 lines**, or for **Current only**, which shows the notes of every `running`, `failed`, or `needs_input` step and no other. Full SHALL be the default. The choice SHALL change only how notes are shown: never which steps are listed, nor any note's text.

#### Scenario: Current only

- **WHEN** the user chooses Current only and step 2 failed while step 4 runs, and steps 1 and 3 have notes
- **THEN** the panel shows the notes of steps 2 and 4 and no other step's note, and still lists all of the workflow's steps

#### Scenario: Current only shows a step that needs the user

- **WHEN** the user chooses Current only, step 3 needs input with the note "Keep workflows per terminal?", and done steps 1 and 2 have notes
- **THEN** the panel shows step 3's note and no other step's note

#### Scenario: Current only with no current step

- **WHEN** the user chooses Current only and every step with a note is done or skipped
- **THEN** the panel shows no notes and lists every step

#### Scenario: A note follows its step's status

- **WHEN** the user has chosen Current only and an agent sets the running step 4 to done and step 5, which has a note, to running
- **THEN** step 4's note is no longer shown and step 5's note is shown

#### Scenario: 2 lines

- **WHEN** the user chooses 2 lines and a done step's note runs to five lines at the panel's width
- **THEN** the panel shows the first two lines of that note and every step's title

#### Scenario: Back to Full

- **WHEN** the user chooses 2 lines, then Full
- **THEN** every step's note is shown in full again

#### Scenario: Full by default

- **WHEN** a device has never chosen a note density
- **THEN** the expanded panel shows every step's note in full

#### Scenario: The rail shows no notes

- **WHEN** the user has chosen Full and collapses the panel
- **THEN** the rail shows the step markers and the workflow's title, or its name when it has none, and no note

#### Scenario: Choosing a density in the overlay

- **WHEN** the user opens the overlay in a narrow pane and chooses Current only from its ⋯ menu with the keyboard
- **THEN** the overlay stays open showing notes for Current only, the terminal receives no input, Escape still closes the overlay, and reopening it shows Current only

#### Scenario: The header at the narrowest panel

- **WHEN** the panel is drawn at its 200-pixel minimum, or the overlay narrower than that, with a workflow title and a workflow name each longer than the panel is wide
- **THEN** the title and the name wrap, the progress line wraps only between its parts, the ⋯ control and the collapse control are both fully visible and usable, and the opened menu lies inside the window

### Requirement: Workflow text is shown as text

Workflow names, titles, opening prompts, step titles, step prompts, and notes SHALL be rendered as plain text. No markup, link, or script in them SHALL be interpreted.

#### Scenario: Note containing markup

- **WHEN** an agent sets a note of `<img src=x onerror=alert(1)>`
- **THEN** the panel shows those characters and nothing else happens

### Requirement: Collapsed workflow rail

Collapsed, the vertical panel SHALL be a narrow rail of one marker per step, arranged as the expanded panel arranges them: steps in sequence joined by a line, and each bracket drawn as a capsule around its tracks, coloured as the bracket is, with a short rule between tracks when any track holds more than one step. The rail SHALL be 36 pixels wide, wider by 8 pixels for each level a capsule nests inside another, and never wider than 72 pixels. A marker SHALL show the step's icon, or, when the step has none, a check for `done`, a dot for `running`, a cross for `failed`, an exclamation mark for `needs_input`, a dash for `skipped`, and nothing for `not_started`. The marker SHALL be filled green for `done`, outlined amber for `running`, filled red for `failed` and `needs_input`, outlined grey for `not_started`, and dashed grey and dimmed for `skipped`. Each marker SHALL have an accessible name made of the step's title and status. At the foot of the rail, below the markers, the rail SHALL show the workflow's title, or its name when it has none, rotated to read from bottom to top, shortened with an ellipsis when the rail is too short for it.

#### Scenario: Collapsed rail

- **WHEN** a terminal's workflow is a plain list with four steps done, one running, and five not started, and the panel is collapsed
- **THEN** the rail is 36 pixels wide and shows four green markers, one amber marker, and five grey markers in order, and the terminal ends to the left of the rail

#### Scenario: A nested bracket widens the rail

- **WHEN** a workflow's arrangement holds a bracket inside another bracket and the panel is collapsed
- **THEN** the rail is 44 pixels wide and shows a capsule inside a capsule

#### Scenario: The rail's width is bounded

- **WHEN** a workflow's brackets nest six levels deep and the panel is collapsed
- **THEN** the rail is 72 pixels wide

#### Scenario: Step without an icon

- **WHEN** a done step has no icon
- **THEN** its marker shows a check

#### Scenario: Skipped step on the rail

- **WHEN** a step with an icon is skipped and the panel is collapsed
- **THEN** its marker shows its icon, dashed grey and dimmed, distinct from both a done marker and a not-started marker, and its accessible name ends with "skipped"

### Requirement: Expanded workflow panel

Expanded, the vertical panel SHALL also show the workflow's title and name, how many steps are done, how many are running and need input, the time elapsed since the first step started, a collapsible brief holding the opening prompt, and each step's title, its duration once it has ended or running time while it runs, and its note as the panel's step note density allows, in the arrangement its dependencies give. Every `running` or `needs_input` step SHALL be highlighted. A skipped step's title SHALL be struck through and dimmed, and it SHALL show no duration and its note as the density allows.

#### Scenario: Reading the brief

- **WHEN** the user opens the brief in the expanded panel
- **THEN** it shows the workflow's opening prompt as plain text

#### Scenario: Skipped step in the expanded panel

- **WHEN** step 6 of eight is skipped with the note "not a visual change" and steps 1 to 5 are done
- **THEN** the panel shows step 6's title struck through with that note and no duration, and counts six of eight steps done

#### Scenario: Two steps highlighted

- **WHEN** two steps in a bracket are running
- **THEN** both are highlighted and the panel says two are running

### Requirement: Expanded workflow drawer

Expanded, the horizontal drawer SHALL show the workflow's title and name, how many steps are done, how many are running and need input, the time elapsed since the first step started, its ⋯ control, and a collapse control, above a metro map of the workflow. The map SHALL place each step as a station in a column one further right than the furthest of the steps it waits on, with steps that wait on nothing in the first column, and SHALL draw a line from each step to each step that waits on it: solid green once the step it leaves is done, dashed otherwise. A station SHALL show the step's marker as the rail draws it, the step's title shortened with an ellipsis to fit, and its duration once it has ended or its running time while it runs. The expanded drawer SHALL be as tall as its header and map need, and no taller than 240 pixels; when the map is wider or taller than the drawer, the map SHALL scroll inside the drawer and the terminal SHALL keep its size. Stations SHALL be reachable with Tab and movable between with the arrow keys, and Enter or a click SHALL select one. Selecting a station SHALL show that step's title, status, time, and note in full beneath the map, with the panel's Skip or Restore action when the step offers one.

#### Scenario: The drawer draws the plan

- **WHEN** a workflow has "Propose", then "Codex review" and "Spec review" each waiting on "Propose", then "Amend" waiting on both, "Propose" is done, and both reviews are running, and the drawer is expanded
- **THEN** the drawer shows "Propose" in the first column, both reviews stacked in the second column, and "Amend" in the third, with solid green lines leaving "Propose" and dashed lines into "Amend"

#### Scenario: Selecting a station from the keyboard

- **WHEN** the user tabs into the map, presses Arrow Right to reach the second station, and presses Enter
- **THEN** the drawer shows the second step's detail and the terminal receives none of those keys

#### Scenario: Selecting a station

- **WHEN** the user selects a failed station whose note is "tests timed out"
- **THEN** the drawer shows that step's title, its status, and the note "tests timed out", and offers Skip

### Requirement: Launch text

Launching SHALL create the terminal's workflow from the template with every step `not_started`, then type the launch text into the terminal and submit it once. The launch text SHALL be `/goal `, followed by the template's opening prompt, followed by a fixed instruction: call `get_workflow`; when the workflow has no title, call `set_workflow_title` with a short title naming the task; start a step only once every step in its `after` list is done or skipped; steps that are ready at the same time may be worked at the same time; set each step to `running` before starting it, follow its prompt, and set it to `done` with a one-line note, `failed` with the reason, or `needs_input` when it needs the user; set a step it has been told to drop, or that does not apply, to `skipped` with a one-line reason; and continue until every step is done or skipped. The launch text SHALL be bounded to 16 KiB, and a launch over the bound SHALL be refused before anything changes.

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

While the active terminal's workflow is unfinished, the Command Bar SHALL list **Resume workflow** with the workflow's title, or its name when it has none, above every other workflow entry. Choosing it SHALL type the resume text into that terminal and submit it once, as launching does, and SHALL change no step. The resume text SHALL be `/goal `, followed by the workflow's opening prompt, followed by a fixed instruction to call `get_workflow`, treat it as the source of truth, give it a title with `set_workflow_title` when it has none, continue every active step and then every other step that is not done or skipped as its dependencies allow, starting from the resume point, with ready steps worked at the same time when possible, and set a step that does not apply to `skipped` with a one-line reason.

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

Terminay SHALL expose `create_workflow`, `get_workflow`, `update_workflow_step`, and `set_workflow_title`. Each SHALL take an optional terminal and act on the calling terminal when none is given. A given terminal SHALL be resolved within the caller's reach, and one outside it SHALL fail with `terminal_not_found`. A step SHALL be addressed only by its id, never by its title or position.

- `create_workflow` takes either a `template_id`, or a name, an optional opening prompt, and one to 50 steps each with a title, a prompt, an optional icon, an optional `id`, and an optional `after`, under the workflow size bounds. A step's `after` SHALL name earlier steps of the same request by the `id` given to them; the server SHALL assign every step a new id and map `after` to the new ids. It also takes, with either form, an optional `title` and an optional `replaceWorkflowId`. It attaches a new workflow with every step `not_started` and returns the workflow with its id and step ids. With a `template_id`, the workflow SHALL be a copy of that template's name, opening prompt, steps, and dependencies, recording the template it came from, with new workflow and step ids. A call that gives both a `template_id` and a name, opening prompt, or steps SHALL fail with `bad_request`. A call whose `after` names an id given to no earlier step of the request, or whose given ids repeat, SHALL fail with `bad_request` naming the step. An unknown `template_id` SHALL fail with `template_not_found`. `create_workflow` SHALL fail with `workflow_exists`, naming the attached workflow's id, when the terminal has an unfinished workflow whose id is not `replaceWorkflowId`. Every refusal SHALL change nothing.
- `get_workflow` returns the terminal's workflow: its id, name, title, opening prompt, resume point, ready step ids, every step's id, title, prompt, icon, `after`, status, note, and times, and the id of the template it was copied from, or none. It SHALL fail with `no_workflow` when the terminal has none.
- `update_workflow_step` takes a step id, a status, and an optional note, and applies the step status and time rules. An unknown step id SHALL fail with `step_not_found` and change nothing.
- `set_workflow_title` takes a workflow id and a title, and replaces that workflow's title; a title that is empty once trimmed clears it. When the id is not the attached workflow's, the call SHALL fail with `no_workflow` and change nothing. It returns the workflow, and SHALL fail with `no_workflow` when the terminal has none or its workflow could not be restored.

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

#### Scenario: Creating over an unfinished workflow

- **WHEN** an agent calls `create_workflow` on a terminal whose workflow is unfinished, without that workflow's id as `replaceWorkflowId`
- **THEN** the call fails with `workflow_exists` naming the attached workflow, and it is unchanged

#### Scenario: Agent titles its workflow

- **WHEN** an agent in a terminal with a workflow calls `set_workflow_title` with that workflow's id, "#42 Security headers", and no terminal
- **THEN** the result carries that title, every client shows it, and no step, name, or terminal title changes

#### Scenario: Clearing a title

- **WHEN** an agent calls `set_workflow_title` with its workflow's id and a title of only spaces
- **THEN** the workflow has no title

#### Scenario: Titling a workflow that was replaced

- **WHEN** an agent calls `set_workflow_title` with the id of a workflow that has since been replaced
- **THEN** the call fails with `no_workflow` and the attached workflow's title is unchanged

#### Scenario: Titling without a workflow

- **WHEN** an agent calls `set_workflow_title` on a terminal that has no workflow
- **THEN** the call fails with `no_workflow`
