## MODIFIED Requirements

### Requirement: Workflows widget

The Workflows widget SHALL list every workflow the Workflows section lists, each led by its label, with its current step in words as the workflow names it beneath, less prominently, and with its progress dial, its step bar, and how many steps are done. Unfinished workflows SHALL come first: those with a step needing input or failed, then those with a step running, then the rest; finished workflows SHALL follow, most recently finished first. The current step SHALL be the first of the workflow's current steps. Elapsed time SHALL be the time since the current step started, and SHALL be shown only while that step is running or needs input. A workflow that could not be restored SHALL be listed as such.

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

### Requirement: Workflows section lists the window's workflows

The Workflows section SHALL show every open workflow of a terminal panel that the window's dashboard lists, and every workflow of the server's bots, in the section's chosen view. It SHALL also show an ended workflow, when the window's dashboard lists its project, saying that it has ended and never that it needs the user. A bot's workflow SHALL leave the section one day after its last step ended, and an ended one a day after it ended. While the section is not narrow and shows Columns, the columns SHALL form one horizontally scrolling row. An open workflow whose terminal the dashboard does not list SHALL NOT be shown. The section SHALL cover the window's one server and SHALL NOT merge workflows across servers.

#### Scenario: Workflows from two projects

- **WHEN** project A has two terminals with workflows and project B has one
- **THEN** the Workflows section shows three workflows

#### Scenario: A terminal with two workflows

- **WHEN** one terminal has two workflows
- **THEN** the section shows both, and each opens that terminal

#### Scenario: A bot's workflow

- **WHEN** the bot Bird has an unfinished workflow
- **THEN** the section shows it under the name Bird, and it counts as needing the user when a step needs input

#### Scenario: A day after finishing

- **WHEN** a bot's workflow finished 25 hours ago
- **THEN** the section does not show it

#### Scenario: A closed terminal

- **WHEN** a terminal with a workflow is closed
- **THEN** the section does not show that workflow

#### Scenario: An ended workflow

- **WHEN** the shell of a terminal with a workflow exited an hour ago and its tab is still open
- **THEN** the section shows the workflow as it was, with "Ended"

#### Scenario: Terminal the dashboard does not list

- **WHEN** the server reports a workflow for a terminal session that no dashboard panel row holds
- **THEN** no workflow is shown for it

### Requirement: Opening a workflow's terminal

Each column's heading, the workflow's label, SHALL be the control that opens its terminal, exactly as activating that terminal's row on the dashboard does, including for a terminal in the automation space or in a project another workspace view shows. The heading SHALL be reachable with the keyboard and activated with Enter or Space, and its accessible name SHALL begin with the label's visible text and say that it opens the terminal. No other control SHALL open the terminal or sit beside the heading, so the heading has the header's full width. For a bot's workflow the heading SHALL open that bot's Workflows page instead, and its accessible name SHALL say so. The heading of an ended workflow SHALL say so in its accessible name, and SHALL open its terminal when the dashboard lists it. A column whose terminal went away since it was drawn SHALL do nothing when activated. Apart from deleting a workflow the user has confirmed, the section SHALL NOT change any workflow or step, and it SHALL NOT type into any terminal.

#### Scenario: Opening the terminal

- **WHEN** a user activates the heading of a column whose terminal is in a project of this window
- **THEN** the project is selected, Home is left, and that terminal is focused

#### Scenario: Opening from the keyboard

- **WHEN** a user moves focus to a column's heading with Tab and presses Enter
- **THEN** that column's terminal opens as it does when the heading is clicked

#### Scenario: The heading uses the header's full width

- **WHEN** a column shows a workflow titled "#839 Too eager wrapping on workflows"
- **THEN** the heading is the only control that opens the column's terminal, and its right edge is the header's content edge, so it wraps only where the column ends

#### Scenario: Spoken name of an untitled workflow

- **WHEN** a workflow has no title and its terminal is titled "issue-35"
- **THEN** its heading's accessible name is "issue-35, open terminal", without the title twice

#### Scenario: Automation terminal

- **WHEN** a user activates the heading of a column whose terminal is in the automation space
- **THEN** Home stays selected and that terminal opens in a Home tab, as from the dashboard

#### Scenario: A pull request link stays clear of the heading

- **WHEN** a column's workflow is in a folder with open pull request #285
- **THEN** the `PR #285` link sits below the progress line, clicking anywhere on it opens the pull request and not the terminal, and the heading still reaches the header's content edge

#### Scenario: A bot's workflow

- **WHEN** a user activates the heading of a column for a workflow of the bot Bird
- **THEN** Bird's Workflows page opens

#### Scenario: Stale column

- **WHEN** a user activates the heading of a column whose terminal was closed a moment before
- **THEN** nothing is opened and no error is shown

### Requirement: A workflow's label on Home

On Home, a workflow's label SHALL be its title, or its terminal's title when it has none. A bot's workflow without a title, and an untitled ended one whose terminal the dashboard does not list, SHALL use its name. Beneath or beside the label, less prominently, the Workflows section SHALL show the workflow's name and its owner, the terminal's title or the bot's name, leaving out whichever equals the label, and leaving out the name where the workflow's group shows it. The Workflows and Needs you widgets SHALL lead a workflow's row with its label. The label SHALL follow the workflow's title and the terminal's title as they change. The name SHALL still group workflows, so that titled workflows from one template form one group. A workflow that could not be restored SHALL keep "Workflow could not be restored" as its label.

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
