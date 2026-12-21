## ADDED Requirements

### Requirement: Deleting a workflow from the Workflows section

Every workflow the section shows SHALL have a control named for it that offers **Delete…**: on each Stack card, List row and column, and on the narrow workflow page. It SHALL be offered whatever the workflow's state and owner, including one that has ended and one that could not be restored. Choosing it SHALL ask first, naming the workflow, saying that its steps and notes are deleted and cannot be brought back and, for an unfinished one that has not ended, that an agent working through it is not stopped. Cancelling SHALL change nothing. Confirming SHALL delete that workflow only, and leave its terminal or bot as it was. When it cannot be deleted, the section SHALL say so and keep showing it. In Columns the control SHALL NOT take width from the heading.

#### Scenario: Deleting a finished workflow
- **WHEN** a user chooses Delete… for a finished workflow in Stack and confirms
- **THEN** the workflow leaves the section, its terminal keeps running, and the other workflows stay

#### Scenario: Cancelling
- **WHEN** a user chooses Delete… for a workflow and then cancels
- **THEN** the workflow is still shown and unchanged

#### Scenario: Any state, any view
- **WHEN** the section shows a running workflow, a bot's, an ended one and one that could not be restored, in Stack, List or Columns
- **THEN** each has its own Delete…

#### Scenario: Asking about a running workflow
- **WHEN** a user chooses Delete… for a workflow titled "#35 Login rate limiter lockout" with a step running
- **THEN** the question names it, says the delete cannot be undone, and says an agent working through it is not stopped

#### Scenario: A bot's workflow
- **WHEN** a user deletes a bot's workflow from the section
- **THEN** it leaves the section and the bot's Workflows page, and the bot is unchanged

#### Scenario: On a phone
- **WHEN** a user opens a workflow in the narrow section, chooses Delete… and confirms
- **THEN** the workflow is deleted and the list is shown again

#### Scenario: The server refuses
- **WHEN** a confirmed delete fails
- **THEN** the section says the workflow could not be deleted, and still shows it

## MODIFIED Requirements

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

### Requirement: Unrestorable workflow column

A workflow that could not be restored SHALL be shown as a column whose heading is "Workflow could not be restored", names its terminal and project, and has the Needs you tone. Its heading SHALL open its terminal, and its only other control SHALL be the one that deletes it. For text filtering it SHALL match on its terminal title and project name, and grouped by Workflow it SHALL be in a group of that name.

#### Scenario: Unrestorable

- **WHEN** a terminal's workflow could not be restored
- **THEN** its column's heading says "Workflow could not be restored", the column names the terminal and counts toward Needs you, the heading is the control that opens that terminal, and the workflow can be deleted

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

### Requirement: A workflow's pull request on Home

The Workflows widget, and the Workflows section's columns, Stack cards, List rows, narrow page rows, and narrow workflow page SHALL show the pull request of the folder holding a workflow's terminal, from that folder's worktree properties: its number, its state unless open, and its checks' tone and headline count as the Folders row words them. Every workflow in one folder SHALL show that folder's one pull request. An unrestorable workflow SHALL show none.

#### Scenario: Open pull request with failing checks

- **WHEN** a workflow's terminal is in a folder whose worktree has open pull request #285 with 2 failed, 12 passed, and 2 pending checks
- **THEN** the workflow's column shows a `PR #285` link and `2 failed` in the failed tone, and its Workflows widget row says `PR #285 · 2 failed`

#### Scenario: Running checks

- **WHEN** a workflow's folder has open pull request #285 with 3 pending and 9 passed checks and none failed
- **THEN** the workflow shows `PR #285` and `3 running` in the running tone

#### Scenario: Draft, merged, and closed pull requests

- **WHEN** a workflow's folder has pull request #301 in state `draft`, `merged`, or `closed`
- **THEN** the workflow shows `PR #301` followed by `draft`, `merged`, or `closed`

#### Scenario: Two workflows in one folder

- **WHEN** two terminals with workflows are in a folder whose worktree has open pull request #285
- **THEN** both workflows show `PR #285`

#### Scenario: Pull request changes state

- **WHEN** the extension publishes that a workflow's pull request was merged
- **THEN** the workflow shows `merged` without the user reloading Home

#### Scenario: Pull request goes away

- **WHEN** the extension clears a worktree's properties, or the extension is disabled
- **THEN** that folder's workflows stop showing a pull request

#### Scenario: Unrestorable workflow

- **WHEN** a workflow that could not be restored is in a folder with a pull request
- **THEN** its column shows no pull request, and its heading and the control that deletes it are its only controls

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

### Requirement: Workflows ends on its header's trailing edge
From 600px, the Workflows section's header controls, its group summaries in every layout, and the content of its cards in Stack SHALL end on one trailing edge, the page's 24px edge, as their words start on its leading edge. Tiles that scroll sideways in Columns are measured at their leading edge only.

#### Scenario: A card in Stack
- **WHEN** Home's Workflows section shows a workflow as a card in Stack in a window at least 600px wide
- **THEN** the Display button, each group's summary, the card's content, and More, the last control after its status and Steps, end on one line

#### Scenario: Grouped rows of tiles
- **WHEN** the section is grouped by project and laid out as Columns in Rows in a window at least 600px wide
- **THEN** each group's summary ends on the same line as the Display button
