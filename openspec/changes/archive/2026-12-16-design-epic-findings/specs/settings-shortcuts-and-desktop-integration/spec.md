## MODIFIED Requirements

### Requirement: Show Dashboard command

**Show dashboard** SHALL be a first-class application command that selects the Home dashboard in the focused workspace view. It SHALL appear in the View menu on Desktop and in the browser host's in-page menu, SHALL be searchable in the Command bar, and SHALL be rebindable in the shortcut settings surface like every other command, with a default accelerator of `CmdOrCtrl+0`. It SHALL require no active panel and SHALL remain available when a workspace view holds no projects.

#### Scenario: Invoking the command

- **WHEN** a user invokes **Show Dashboard**
- **THEN** the focused workspace view selects the Home dashboard

#### Scenario: Default accelerator

- **WHEN** a user has not rebound the command
- **THEN** `CmdOrCtrl+0` invokes it and the shortcut settings surface shows it as the default

#### Scenario: No projects open

- **WHEN** a workspace view holds no projects
- **THEN** **Show dashboard** is still available and still selects the Home dashboard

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

- **WHEN** a user runs **Show dashboard** with no active panel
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

- **WHEN** a user opens the Command Bar and has typed nothing
- **THEN** commands, macros, and, while a terminal is active, workflow templates are listed and no places are

#### Scenario: Opening on Home

- **WHEN** a user presses the Command bar shortcut while Home is selected
- **THEN** the Command bar opens over Home, lists view-scoped commands, and lists no command that requires a project

#### Scenario: No project in the window

- **WHEN** a user opens the Command Bar in a window that holds no project
- **THEN** it opens, lists view-scoped commands and places, and lists no command that requires a project

#### Scenario: Searching for a workflow

- **WHEN** a user types part of a workflow template's name into the Command bar while a terminal is active
- **THEN** that template is listed in its category's workflow group

### Requirement: Management surface commands

File and the Command bar SHALL expose **Create a new terminal tab**, **Create a new project**, and then the management surfaces **Remote control**, **Extensions…**, **Macros**, **Recordings**, and **Settings** through the same semantic route and command model. **Remote control** SHALL open or focus the connection-management window on Desktop, and **Extensions…** SHALL open or focus the established Settings window at the Extensions section. Web SHALL use the corresponding in-page routes. These surfaces SHALL manage the selected Terminay Server or host connection list, not project or tab editor sheet chrome.

#### Scenario: Opening Remote Control on Desktop

- **WHEN** a user invokes **Remote Control** on Desktop
- **THEN** the connection-management window opens or is focused

#### Scenario: Opening Extensions

- **WHEN** a user invokes **Extensions…**
- **THEN** the established Settings window opens or is focused at the Extensions section

#### Scenario: Web management routes

- **WHEN** a user invokes any management surface on the web host
- **THEN** the corresponding in-page route opens

### Requirement: Application close confirmation

Closing Terminay SHALL proceed immediately when every terminal is at its shell prompt. If any terminal in any open project has a non-shell foreground process, Desktop SHALL report the affected terminal count and ask whether to **Quit Terminay** or **Keep Running**. **Keep Running** SHALL be the default and cancel action. One accepted quit SHALL NOT ask about running terminals again; only unsaved Settings edits may still be asked about.

#### Scenario: Idle application closes

- **WHEN** every terminal is at its shell prompt, no window holds unsaved edits, and the user closes Terminay
- **THEN** the application closes without a warning

#### Scenario: Foreground work present

- **WHEN** any terminal in any open project has a non-shell foreground process and the user closes Terminay
- **THEN** Desktop reports the affected terminal count and offers **Quit Terminay** or **Keep running**, with **Keep running** as the default and cancel action

#### Scenario: Keep Running chosen

- **WHEN** the user dismisses the close alert or chooses **Keep running**
- **THEN** every project and terminal keeps running

#### Scenario: Quit accepted

- **WHEN** the user chooses **Quit Terminay**
- **THEN** graceful shutdown proceeds without a second close confirmation

### Requirement: Show Status Bar command

**Show status bar** SHALL be a first-class application command that toggles the device-local status bar visibility setting. It SHALL appear in the View menu on Desktop as a checkbox item reflecting the current setting, and in the browser host's in-page View menu as a checked item reflecting the same setting. It SHALL be searchable in the Command bar and rebindable in the shortcut settings surface, with no default accelerator. It SHALL require no active panel. The setting SHALL be classified as device-local, SHALL default to shown, and SHALL NOT be written to server-owned settings.

#### Scenario: Toggling from the View menu

- **WHEN** a Desktop user chooses **View → Show status bar** while the status bar is shown
- **THEN** the status bar hides and the menu item is no longer checked

#### Scenario: Browser in-page menu

- **WHEN** a browser host renders its in-page View menu
- **THEN** it offers **Show status bar** checked according to the device's setting

#### Scenario: Device-local setting

- **WHEN** a user hides the status bar on one device
- **THEN** other devices connected to the same server keep their own status bar setting

### Requirement: Open Command Bar command reach

**Open command bar** SHALL be reachable without a keyboard on every host. It SHALL appear in the Desktop application menu and in the browser host's in-page menu, and SHALL be rebindable in the shortcut settings surface like every other command, with a default accelerator of `CmdOrCtrl+L`. On a host with no keyboard it SHALL additionally be reachable from a workspace chrome control, because it is the only route to the commands and macros the compact chrome draws no control for.

#### Scenario: Browser host in-page menu
- **WHEN** a user opens the browser host's View menu
- **THEN** **Open command bar** is listed there and invoking it opens the Command bar

#### Scenario: Desktop native menu
- **WHEN** a user opens the Desktop application menu
- **THEN** **Open command bar** is listed there with its configured accelerator

#### Scenario: A host with no keyboard
- **WHEN** a workspace is presented on a host that cannot send `CmdOrCtrl+L`
- **THEN** a chrome control opens the Command Bar without any keystroke

### Requirement: Editing commands

Tab editing and project editing SHALL be first-class application commands. **Edit active tab** SHALL open the editor for the terminal, file, or folder tab in front, and **Edit active project** SHALL open the editor for the project in front. Both SHALL be searchable in the Command bar, SHALL appear in the Desktop application menu and in the browser host's in-page menu, and SHALL be rebindable in the shortcut settings surface like every other command, with no default accelerator. Each SHALL open the same editor its direct gesture opens, in the current host's auxiliary-route presentation, so an editor is never reachable by gesture alone.

#### Scenario: Editing the tab in front
- **WHEN** a user invokes **Edit Active Tab** with a tab in front
- **THEN** that tab's editor opens, the same editor a double-click or long-press on it opens

#### Scenario: Editing the project in front
- **WHEN** a user invokes **Edit Active Project** with a project in front
- **THEN** that project's editor opens, the same editor a long press on its switcher heading opens

#### Scenario: Nothing in front
- **WHEN** a user invokes **Edit Active Tab** with no tab in front
- **THEN** no editor opens and the workspace reports that a tab must be open first

#### Scenario: Searchable in the Command Bar
- **WHEN** a user searches the Command Bar for either command
- **THEN** it is returned with its user-configured shortcut shown

### Requirement: Manual update check

The desktop Help menu SHALL offer **Check for Updates…**. Choosing it SHALL
check the selected update channel immediately, regardless of when the last
check ran, and SHALL report the outcome in a native dialog once the check
settles. A manual check SHALL follow the same download, verification, and
installation rules as a scheduled check, and SHALL NOT install anything by
itself. The title-bar update action SHALL reflect the result of a manual check
as soon as it settles. Only the native menu SHALL be able to bypass the
scheduled pacing; a renderer SHALL NOT.

#### Scenario: Nothing newer

- **WHEN** the user chooses Check for updates and the channel has nothing newer
  than the running version
- **THEN** a dialog says Terminay is up to date and names the running version
  and channel

#### Scenario: Newer release found shortly after a scheduled check

- **WHEN** a scheduled check ran a minute ago and the user chooses Check for
  Updates… after a newer release was published
- **THEN** the release feed is checked again immediately
- **AND** a dialog names the newer version and says it is downloading
- **AND** the title-bar update action appears once the download is verified,
  without waiting for the next scheduled check

#### Scenario: Update already downloaded

- **WHEN** the user chooses Check for updates and a downloaded update is
  waiting and nothing newer exists
- **THEN** a dialog names that version and says it is ready to install

#### Scenario: Check fails

- **WHEN** the release feed is unreachable during a manual check
- **THEN** a dialog says the check failed and gives the reason
- **AND** the workspace is unaffected

#### Scenario: Check already running

- **WHEN** the user chooses Check for Updates… while a check is in flight
- **THEN** no second check starts and the dialog reports the running check's
  outcome
