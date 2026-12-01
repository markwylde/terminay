## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Workflow column content

Each column SHALL show the workflow's label as its heading, its project, name, and terminal title as the workflow's label requirement allows, steps done out of total, the time since its first step started or that it is finished, a collapsible brief holding the opening prompt, and each step's marker, time, and note as the expanded vertical workflow panel shows them, in the same arrangement and brackets. Every `running`, `failed`, or `needs_input` step SHALL be highlighted. All workflow text SHALL be rendered as plain text.

#### Scenario: Running step

- **WHEN** a workflow has three of seven steps done with notes, and its fourth step has been running for 14 minutes
- **THEN** its column shows "3 of 7 done", the three notes, and the fourth step highlighted with "14m"

#### Scenario: Earlier failure and a running step

- **WHEN** step 2 failed and step 4 is running
- **THEN** both steps are highlighted

#### Scenario: Parallel steps in a column

- **WHEN** a workflow's "Codex review" and "Spec review" each wait only on "Propose"
- **THEN** its column shows them as two tracks of a bracket after "Propose"

#### Scenario: Note containing markup

- **WHEN** a step's note is `<img src=x onerror=alert(1)>`
- **THEN** the column shows those characters and nothing else happens

### Requirement: Workflows text filter

The section SHALL offer a text filter that shows only workflows whose title, name, terminal title, or project name contains the text, ignoring case. The section SHALL state how many workflows it shows out of how many there are.

#### Scenario: Text filter

- **WHEN** a user types "pairing" and one terminal is titled "claude · pairing"
- **THEN** only that terminal's workflow is shown, and the count reads "1 of" the total

#### Scenario: Filtering by a workflow's title

- **WHEN** a user types "lockout" and one workflow is titled "#35 Login rate limiter lockout"
- **THEN** that workflow is shown

### Requirement: Workflows grouping

The section SHALL offer grouping by **None**, **Project**, or **Workflow**. By Project, each project's workflows SHALL form one group named by the project; by Workflow, workflows sharing a name SHALL form one group named by it. Each group SHALL state how many workflows it holds and how many have each of the Needs you, Working, and Done tones. Groups SHALL be ordered by their first workflow under the chosen sort. A column SHALL NOT repeat the project or workflow name its group shows, except as its label.

#### Scenario: Grouping by project

- **WHEN** a user groups by Project with workflows in three projects
- **THEN** three groups are shown, each named by its project, and no column names its project

#### Scenario: Grouping by workflow

- **WHEN** a user groups by Workflow and three workflows are named "OpenSpec: Propose → Ship"
- **THEN** one group of that name holds those three columns

### Requirement: Workflows sort

The section SHALL offer four sorts. **Needs you first** SHALL order by tone (Needs you, Working, Idle, Done), then by most recent step time. **Recently updated** SHALL order by the latest start or end time of any step, newest first, with workflows that have none last. **Most progress** SHALL order by share of steps done, most first. **Name** SHALL order by the label shown, then workflow name, then terminal title.

#### Scenario: Needs you first

- **WHEN** one workflow is running, one has a failed step, and one is finished
- **THEN** the failed one comes first, then the running one, then the finished one

#### Scenario: Recently updated

- **WHEN** workflow A's latest step started 2 minutes ago and workflow B's ended 10 minutes ago
- **THEN** A comes before B

#### Scenario: Sorting by name

- **WHEN** a user sorts by Name and two workflows from one template are titled "Beta" and "Alpha"
- **THEN** "Alpha" comes before "Beta"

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
