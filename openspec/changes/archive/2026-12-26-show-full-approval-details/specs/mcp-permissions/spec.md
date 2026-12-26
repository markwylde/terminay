## ADDED Requirements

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
