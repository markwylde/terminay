## MODIFIED Requirements

### Requirement: Needs you widget

The Needs you widget SHALL list, in this order: first every agent in Needs you, every bot session waiting on a decision or permission, and every workflow whose current step needs input, ordered oldest first by when each entered that state (an agent's state start, a session's start, a step's start); then every workflow with a failed step and no step needing input, oldest failure first. It SHALL show how many items are waiting and, when none are, say that nothing needs the user. A workflow's row SHALL lead with its label, with the step that needs the user or failed, and its project, beneath, less prominently.

#### Scenario: Everything that needs the user in one place

- **WHEN** one agent is waiting, one bot session asks for permission, and one workflow step needs input
- **THEN** the Needs you widget lists all three, and activating the bot session opens that bot's tab

#### Scenario: A workflow that needs the user

- **WHEN** a workflow titled "#35 Login rate limiter lockout" has the step "Approve rollout" needing input
- **THEN** its Needs you row's first line is "#35 Login rate limiter lockout" and its second line says "Approve rollout" needs the user

#### Scenario: Nothing waiting

- **WHEN** no agent, bot session, or workflow needs the user
- **THEN** the Needs you widget says nothing needs the user

### Requirement: Workflows widget

The Workflows widget SHALL list every workflow attached to a running terminal of the server whose panels the window holds, each led by its label, with its current step in words as the workflow names it beneath, less prominently, and with its progress dial, its step bar, and how many steps are done. Unfinished workflows SHALL come first: those with a step needing input or failed, then those with a step running, then the rest; finished workflows SHALL follow, most recently finished first. The current step SHALL be the first of the workflow's current steps. Elapsed time SHALL be the time since the current step started, and SHALL be shown only while that step is running or needs input. A workflow that could not be restored SHALL be listed as such.

#### Scenario: A running workflow

- **WHEN** a terminal's workflow has three of eight steps done and a step running
- **THEN** the Workflows widget shows that terminal with its dial, the running step's title, "3 of 8", and the time since the step started, and activating it activates that terminal

#### Scenario: Several steps running

- **WHEN** a terminal's workflow has "Server", "UI", and "Docs" running
- **THEN** the Workflows widget names its current step "Server + 2 more" and shows the time since "Server" started

#### Scenario: A finished workflow

- **WHEN** a terminal's workflow has every step done
- **THEN** it is listed after every unfinished workflow, with a full dial

#### Scenario: A titled workflow in the widget

- **WHEN** a workflow titled "#35 Login rate limiter lockout" has a step running
- **THEN** its widget row's first line is "#35 Login rate limiter lockout" and its second line is the running step's title

### Requirement: A workflow's label on Home

On Home, a workflow's label SHALL be its title, or its terminal's title when it has none. Beneath or beside the label, less prominently, the Workflows section SHALL show the workflow's name and the terminal's title, leaving out whichever equals the label, and leaving out the name where the workflow's group shows it. The Workflows and Needs you widgets SHALL lead a workflow's row with its label. The label SHALL follow the workflow's title and the terminal's title as they change. The name SHALL still group workflows, so that titled workflows from one template form one group. A workflow that could not be restored SHALL keep "Workflow could not be restored" as its label.

#### Scenario: Titled workflow on a phone

- **WHEN** a phone shows the Workflows section with a workflow named "Bot Triggered OpenSpec Workflow", titled "#35 Login rate limiter lockout", on the terminal "issue-35" in the project "quackui"
- **THEN** its row's first line is "#35 Login rate limiter lockout", "Bot Triggered OpenSpec Workflow" is on its own line under it, and a line below names "quackui" and "issue-35"

#### Scenario: Untitled workflow on a phone

- **WHEN** a workflow has no title and its terminal is titled "#42 Security headers"
- **THEN** its row's first line is "#42 Security headers", the workflow's name is on its own line under it, and the terminal's title is not repeated

#### Scenario: Title equal to the terminal's title

- **WHEN** a workflow's title and its terminal's title are both "#42 Security headers"
- **THEN** that text appears once on its row or column

#### Scenario: Title set while the section is shown

- **WHEN** an agent sets a workflow's title while the Workflows section is shown
- **THEN** its label changes without the user leaving the section

#### Scenario: Terminal renamed under an untitled workflow

- **WHEN** a terminal whose workflow has no title is renamed while the section is shown
- **THEN** the workflow's label is the new terminal title

#### Scenario: Grouped by Workflow

- **WHEN** a user groups by Workflow and two workflows from one template have different titles
- **THEN** one group named by the workflow's name holds both, each shows its own label, and neither repeats the name

#### Scenario: Opened workflow on a phone

- **WHEN** a user opens a titled workflow's page on a phone
- **THEN** the page's heading is its label, and its project is shown above the heading, and its name and terminal title below it, less prominently
