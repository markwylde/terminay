# workflow-owners Specification

## Purpose

Workflows are one server-wide list. Each workflow is owned by a terminal or a bot, an owner can have several, and every surface that shows workflows is a view of that list.

## Requirements

### Requirement: Workflows are one list with owners

The server SHALL keep workflows as records in one list. Each SHALL have its own id and exactly one owner, either a terminal session or a bot, fixed when it is created. An owner SHALL have any number of workflows up to the bound on open workflows. Creating, changing or deleting one SHALL NOT change another, except where a request names one to replace.

#### Scenario: One terminal, ten workflows
- **WHEN** an agent in a terminal creates ten workflows and sets a step of the third to done
- **THEN** the terminal has ten workflows, each with its own id, and only the third has changed

#### Scenario: Two owners
- **WHEN** a terminal and a bot each create a workflow
- **THEN** each workflow names its own owner, and neither owner's list holds the other's

### Requirement: An ended workflow stays readable

When a terminal session ends while its terminal is still in the workspace, its workflows SHALL be marked ended with the time, and SHALL NOT be deleted until the terminal is closed. An ended workflow SHALL keep its title, steps, statuses and notes, and SHALL NOT be shown on any terminal. It SHALL still be read, changed and deleted by its id, across server restarts, and changing it SHALL NOT make it open again.

#### Scenario: Shell ended half way
- **WHEN** the shell of a terminal whose workflow has four of six steps done exits, its tab stays open, and a client reads that workflow by its id
- **THEN** it receives the workflow with four steps done, marked ended

#### Scenario: Terminal closed half way
- **WHEN** a terminal whose workflow has four of six steps done is closed, and a client reads that workflow by its id
- **THEN** it is told the workflow does not exist

#### Scenario: Updating an ended workflow
- **WHEN** an agent changes the title of an ended workflow by its id
- **THEN** the workflow has the new title and is still marked ended

### Requirement: Finished workflows make way for new work

When a workflow is created on a terminal and every workflow that terminal has is finished, the server SHALL end those first. While any of them is unfinished, creating a workflow SHALL end none.

#### Scenario: Starting again after finishing
- **WHEN** a terminal's only workflow is finished and its agent creates another
- **THEN** the terminal shows only the new one, and the finished one is still readable by its id

#### Scenario: Part way through a batch
- **WHEN** a terminal has one finished and one unfinished workflow and its agent creates a third
- **THEN** the terminal has all three

### Requirement: The workflow list is bounded

An owner SHALL have at most 50 workflows that are unfinished and not ended; creating another SHALL be refused, naming the limit, and SHALL change nothing. The server SHALL keep at most the 200 most recently ended workflows of terminals, and at most the 200 most recently finished workflows of each bot, deleting the oldest beyond that. It SHALL NOT delete an unfinished workflow of a running terminal or of a bot to meet a bound.

#### Scenario: Too many open
- **WHEN** an owner with 50 unfinished workflows creates another
- **THEN** it is refused with the limit, and the 50 are unchanged

#### Scenario: Old ended workflows
- **WHEN** a 201st workflow of a terminal ends
- **THEN** the one that ended first is deleted and the other 200 can still be read

### Requirement: Who sees a workflow

A terminal's workflow SHALL be visible to a client exactly when that terminal is, or, once ended, when the project the terminal was last in is. A bot's workflow SHALL be visible to the clients that may use bots. A workflow a client may not see SHALL be reported as one that does not exist.

#### Scenario: Client limited to one project
- **WHEN** a client limited to project A asks for a workflow owned by a bot, or by a terminal in project B
- **THEN** it is told the workflow does not exist

### Requirement: Several workflows in a terminal's panel

A terminal with more than one workflow SHALL show them as a list at the top of its expanded panel or drawer, in the order they were created, with one open below. Each entry SHALL show the workflow's title, or its name without one, its steps done out of the total, and its state in colour and in words. Choosing an entry SHALL open that workflow. Until the user chooses, the open one SHALL be the newest unfinished workflow, or the newest when all are finished, and when the chosen one goes away the same rule SHALL apply. The collapsed rail and strip SHALL show the open workflow. A terminal with one workflow SHALL show no list.

#### Scenario: Choosing another workflow
- **WHEN** a terminal has workflows "#12" and "#15" and the user chooses "#12" in the list
- **THEN** the panel shows the steps of "#12", and its menu and step actions act on "#12"

#### Scenario: One workflow
- **WHEN** a terminal has one workflow
- **THEN** its panel shows no list

#### Scenario: A workflow in the background needs the user
- **WHEN** "#15" is open and a step of "#12" starts needing input
- **THEN** the entry for "#12" says it needs you, and "#15" stays open

### Requirement: A dial covers every workflow of its terminal

Where a terminal shows a workflow dial, the dial SHALL cover the steps of all its workflows together: filled to the share of all their steps done, and red while any of them has a step that failed or needs input. Its words SHALL name the current step across them. It SHALL hide as finished and seen only when every one is finished.

#### Scenario: One of two needs the user
- **WHEN** a terminal has one workflow with a step running and another with a step needing input
- **THEN** its dial is red

#### Scenario: Progress of two
- **WHEN** a terminal has a workflow with four of four steps done and another with none of four done
- **THEN** its dial is half filled and not hidden

### Requirement: A workflow can name its pull request

A workflow SHALL hold an optional pull request address, an `http` or `https` address of at most 2048 characters set by its agent. Where a workflow's progress is shown on Home, in a message or on its bot's Workflows page, that address SHALL be shown as a link named by the number it ends with. Its state and checks SHALL be shown only where the server already publishes them for a folder with the same pull request. It SHALL take the place of the pull request of the terminal's folder.

#### Scenario: A pull request Terminay knows
- **WHEN** a bot's workflow names the pull request that a project folder on that server also has, with 41 checks running
- **THEN** the workflow shows `PR #1377` and `41 running`

#### Scenario: A pull request Terminay does not know
- **WHEN** a workflow names a pull request that no folder on the server has
- **THEN** it shows a link with the pull request's number and no checks

#### Scenario: Not a web address
- **WHEN** an agent gives a `javascript:` or `file:` address
- **THEN** the call is refused and the workflow is unchanged

### Requirement: A workflow is deleted with its owner

When a terminal is closed, the server SHALL delete every workflow it owns, whatever its state. A terminal is closed once it has left the workspace and its session is not running. When a bot is deleted, the server SHALL delete every workflow that bot owns. When the server starts, once running terminal sessions are reattached, it SHALL delete every workflow whose terminal is neither running nor in the workspace and every workflow whose bot does not exist. A server that runs no bots SHALL keep bots' workflows. A corrupt copy SHALL be set aside instead of deleted, and one whose read fails SHALL be left where it is. A file that cannot be deleted SHALL NOT keep the owner's other workflows, the closing of the terminal or the deletion of the bot from completing, and the next start SHALL delete it. Workflows of other owners SHALL NOT change.

#### Scenario: Closing a terminal
- **WHEN** a terminal with one finished and one unfinished workflow is closed
- **THEN** neither can be read, no list holds them, and another terminal's workflow is unchanged

#### Scenario: Closing a terminal whose shell has ended
- **WHEN** a shell exits, its tab stays open, and the user then closes the tab
- **THEN** its workflow can be read, marked ended, until the tab closes, and not after

#### Scenario: Closing a terminal that is running
- **WHEN** a running terminal is closed and an agent adds a workflow to it before its shell has ended
- **THEN** once the shell has ended the terminal has no workflow

#### Scenario: Closing a project
- **WHEN** a project whose terminals have workflows is closed
- **THEN** those workflows are deleted

#### Scenario: Deleting a bot
- **WHEN** a bot with a finished and an unfinished workflow is deleted
- **THEN** both workflows are deleted, and another bot's are unchanged

#### Scenario: A start after the owner has gone
- **WHEN** the server starts with stored workflows of a terminal that is neither running nor in the workspace, and of a bot that does not exist
- **THEN** those workflows are deleted, and those of terminals still in the workspace are kept

#### Scenario: A server without bots
- **WHEN** a server that runs no bots starts with stored workflows of a bot
- **THEN** they are kept

#### Scenario: A file that cannot be deleted
- **WHEN** a bot is deleted and one of its workflow files cannot be removed
- **THEN** the bot and its other workflows are deleted, no list holds the workflow, and the next start removes the file
