## ADDED Requirements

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

## MODIFIED Requirements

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
