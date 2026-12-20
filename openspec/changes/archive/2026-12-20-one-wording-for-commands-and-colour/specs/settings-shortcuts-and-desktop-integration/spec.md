## RENAMED Requirements

- FROM: `### Requirement: Show Dashboard command`
- TO: `### Requirement: Show tabs command`

## MODIFIED Requirements

### Requirement: Show tabs command

**Show tabs** SHALL be a first-class application command that selects Home in the focused workspace view and opens its Tabs page, or brings that page's tab to the front where one is open. Every route to the command SHALL do the same. It SHALL appear in the View menu on Desktop and in the browser host's in-page menu, SHALL be searchable in the Command bar, and SHALL be rebindable in the shortcut settings surface like every other command, with a default accelerator of `CmdOrCtrl+0`. It SHALL require no active panel and SHALL remain available when a workspace view holds no projects.

#### Scenario: Invoking the command

- **WHEN** a user invokes **Show tabs**
- **THEN** the focused workspace view selects Home with the Tabs page in front

#### Scenario: Default accelerator

- **WHEN** a user has not rebound the command
- **THEN** `CmdOrCtrl+0` invokes it and the shortcut settings surface shows it as the default

#### Scenario: No projects open

- **WHEN** a workspace view holds no projects
- **THEN** **Show tabs** is still available and still opens the Tabs page

#### Scenario: Home was left on another page

- **WHEN** Home was last showing Bots, a project is in front, and a user invokes **Show tabs** by its shortcut, a menu or the Command bar
- **THEN** Home is selected with the Tabs page in front, and no second Tabs tab opens

#### Scenario: Searching for the dashboard

- **WHEN** a user types "dashboard" into the Command bar
- **THEN** **Show tabs** is listed

#### Scenario: Rebound in a browser

- **WHEN** a user has cleared the shortcut of **Show tabs** and chooses it in the browser host's View menu
- **THEN** the Tabs page opens

### Requirement: Command Bar contents

The Command bar SHALL search built-in commands, saved macros, workflow templates, and places. While the active panel is a terminal whose workflow is unfinished, **Resume workflow** SHALL be listed above every workflow template. Built-ins SHALL honour the active panel and project requirement and SHALL display user-configured shortcuts. Commands that act on the workspace view rather than a panel, including **Show tabs**, SHALL remain available when no panel or project is active.

Places SHALL be Home's sections and every project, tab, and agent of every attached connection, every bot of every connection that serves bots, and every automation of every connection that serves automations. Place matching SHALL be case-insensitive substring matching over names, SHALL rank a match at the start of a name or word above one elsewhere, and SHALL return nothing for an empty search, so that the Command bar opens showing commands, macros, and workflows alone. Results SHALL be grouped, with commands, macros, and workflows first and then places by kind — sections, projects, tabs, agents, bots, automations — each kind bounded. Choosing a place SHALL go to it: a section opens as a Home tab, a project or tab is activated as a dashboard row is, an agent as a dashboard agent is, a bot opens its chat tab in Home as its row in Home's sidebar does, and an automation opens in its Home tab. With more than one connection attached, a place SHALL name the server it belongs to.

The Command bar SHALL open whichever view is selected, including Home and a window that holds no project. A command that requires a project SHALL be left out of the results when no project is in front: while Home is selected, and when the window holds no project.

#### Scenario: Searching the Command Bar

- **WHEN** a user searches the Command bar
- **THEN** built-in commands and saved macros are returned with their user-configured shortcuts shown

#### Scenario: Command requiring an active panel

- **WHEN** a built-in command requires an active panel or project that is not present
- **THEN** the command honours that requirement rather than running

#### Scenario: View-scoped command without an active panel

- **WHEN** a user runs **Show tabs** with no active panel
- **THEN** it runs rather than being withheld

#### Scenario: Finding a tab in another project

- **WHEN** a user types part of a tab's title into the Command bar and chooses that tab
- **THEN** the Command bar closes, that tab's project is selected, and the tab is focused

#### Scenario: Finding an automation

- **WHEN** a user types part of an automation's name into the Command bar while a project is in front and chooses it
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

- **WHEN** a user opens the Command bar and has typed nothing
- **THEN** commands, macros, and, while a terminal is active, workflow templates are listed and no places are

#### Scenario: Opening on Home

- **WHEN** a user presses the Command bar shortcut while Home is selected
- **THEN** the Command bar opens over Home, lists view-scoped commands, and lists no command that requires a project

#### Scenario: No project in the window

- **WHEN** a user opens the Command bar in a window that holds no project
- **THEN** it opens, lists view-scoped commands and places, and lists no command that requires a project

#### Scenario: Searching for a workflow

- **WHEN** a user types part of a workflow template's name into the Command bar while a terminal is active
- **THEN** that template is listed in its category's workflow group

### Requirement: Management surface commands

The Command bar SHALL expose **New terminal tab**, **New project**, and the management surfaces **Show remote access**, **Show extensions**, **Show macros**, **Show recordings**, and **Show settings** through the same semantic route and command model as the application menu. **Show remote access** SHALL open or focus the established Settings window at Remote access on Desktop, and **Show extensions** SHALL open or focus the established Settings window at the Extensions section. Web SHALL use the corresponding in-page routes. These surfaces SHALL manage the selected Terminay Server or host connection list, not project or tab editor sheet chrome.

#### Scenario: Opening Remote Control on Desktop

- **WHEN** a user invokes **Show remote access** on Desktop
- **THEN** the established Settings window opens or is focused at Remote access

#### Scenario: Opening Extensions

- **WHEN** a user invokes **Show extensions**
- **THEN** the established Settings window opens or is focused at the Extensions section

#### Scenario: Web management routes

- **WHEN** a user invokes any management surface on the web host
- **THEN** the corresponding in-page route opens

## ADDED Requirements

### Requirement: Commands that open a page are named after it

A command that opens a page SHALL be called "Show" followed by that page's own name in sentence case, such as **Show tabs**, **Show workflows**, **Show recordings**, **Show settings**, **Show remote access**, and **Show performance log**. An application menu MAY list **Settings**, **Import & export**, and **Performance log** by the page's name alone.

#### Scenario: The name matches the page

- **WHEN** a user runs **Show recordings**
- **THEN** the page that opens is titled Recordings

#### Scenario: Searching for a page

- **WHEN** a user types "macros" into the Command bar with a project in front
- **THEN** **Show macros** is listed

### Requirement: A command has one name

A command listed in both the Command bar and the shortcut settings surface SHALL have the same name in both. Anywhere else Settings names a command, it SHALL use that name.

#### Scenario: The same name in both places

- **WHEN** a user compares **Edit active tab** in the Command bar with the Shortcuts category in Settings
- **THEN** it has the same name in both

#### Scenario: Two commands share a shortcut

- **WHEN** a user records the keys of **Show tabs** for another command
- **THEN** that command's row says "Also used by Show tabs"

### Requirement: A command with no shortcut says Not set

In the shortcut settings surface, a command with no shortcut SHALL show "Not set" where its keys would be. It SHALL NOT read as though the command were disabled.

#### Scenario: A command that ships without a shortcut

- **WHEN** a user opens Shortcuts in Settings
- **THEN** **Show recordings** shows "Not set"

#### Scenario: Clearing a shortcut

- **WHEN** a user clears the shortcut of **New terminal tab**
- **THEN** its row shows "Not set"
