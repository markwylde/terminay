## MODIFIED Requirements

### Requirement: Command Bar contents

The Command Bar SHALL search built-in commands, saved macros, workflow templates, and places. While the active panel is a terminal whose workflow is unfinished, **Resume workflow** SHALL be listed above every workflow template. Built-ins SHALL honour the active panel and project requirement and SHALL display user-configured shortcuts. Commands that act on the workspace view rather than a panel, including **Show Dashboard**, SHALL remain available when no panel or project is active.

Places SHALL be Home's sections and every project, tab, and agent of every attached connection, every bot of every connection that serves bots, and every automation of every connection that serves automations. Place matching SHALL be case-insensitive substring matching over names, SHALL rank a match at the start of a name or word above one elsewhere, and SHALL return nothing for an empty search, so that the Command Bar opens showing commands, macros, and workflows alone. Results SHALL be grouped, with commands, macros, and workflows first and then places by kind — sections, projects, tabs, agents, bots, automations — each kind bounded. Choosing a place SHALL go to it: a section opens as a Home tab, a project or tab is activated as a dashboard row is, an agent as a dashboard agent is, a bot opens its chat tab in Home as its row in Home's sidebar does, and an automation opens in its Home tab. With more than one connection attached, a place SHALL name the server it belongs to.

The Command Bar SHALL open whichever view is selected, including Home and a window that holds no project. A command that requires a project SHALL be left out of the results when no project is in front: while Home is selected, and when the window holds no project.

#### Scenario: Searching the Command Bar

- **WHEN** a user searches the Command Bar
- **THEN** built-in commands and saved macros are returned with their user-configured shortcuts shown

#### Scenario: Command requiring an active panel

- **WHEN** a built-in command requires an active panel or project that is not present
- **THEN** the command honours that requirement rather than running

#### Scenario: View-scoped command without an active panel

- **WHEN** a user runs **Show Dashboard** with no active panel
- **THEN** it runs rather than being withheld

#### Scenario: Finding a tab in another project

- **WHEN** a user types part of a tab's title into the Command Bar and chooses that tab
- **THEN** the Command Bar closes, that tab's project is selected, and the tab is focused

#### Scenario: Finding an automation

- **WHEN** a user types part of an automation's name into the Command Bar while a project is in front and chooses it
- **THEN** Home is selected and that automation's tab is in front

#### Scenario: Finding a bot

- **WHEN** a user types part of a bot's name into the Command Bar, whether the bot is on or turned off
- **THEN** the bot is listed under **Bots**, after agents and before automations, with its agent as its detail once the agent is known

#### Scenario: Opening a bot from the Command Bar

- **WHEN** a user chooses a bot place while a project is in front
- **THEN** the Command Bar closes, Home is selected, and that bot's chat tab is in front

#### Scenario: Opening a bot whose tab is already open

- **WHEN** a user chooses a bot place from the Command Bar over Home while that bot's chat tab is already open behind another Home tab
- **THEN** that existing tab comes to the front and no second tab for the bot is opened

#### Scenario: Opening with nothing typed

- **WHEN** a user opens the Command Bar and has typed nothing
- **THEN** commands, macros, and, while a terminal is active, workflow templates are listed and no places are

#### Scenario: Opening on Home

- **WHEN** a user presses the Command Bar shortcut while Home is selected
- **THEN** the Command Bar opens over Home, lists view-scoped commands, and lists no command that requires a project

#### Scenario: No project in the window

- **WHEN** a user opens the Command Bar in a window that holds no project
- **THEN** it opens, lists view-scoped commands and places, and lists no command that requires a project

#### Scenario: Searching for a workflow

- **WHEN** a user types part of a workflow template's name into the Command Bar while a terminal is active
- **THEN** that template is listed in its category's workflow group
