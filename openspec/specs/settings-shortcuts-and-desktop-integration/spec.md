# settings-shortcuts-and-desktop-integration Specification

## Purpose

Settings centralize server, connection-host, and temporary client preferences for terminal rendering and input, shell launch, themes, accessibility, sidebar and file behaviour, recordings, remote access, agents, MCP, dictation, AI features, and Desktop diagnostics. The Command Bar and native menu use the same command model and configurable keyboard accelerators.

## Requirements

### Requirement: Settings behaviour and validation

Settings SHALL support search, editing, and preview where appropriate. They SHALL reject or normalize invalid persisted values, persist in their declared scope, and be resettable to documented defaults.

#### Scenario: Invalid persisted value

- **WHEN** a persisted setting value is invalid
- **THEN** it is rejected or normalized rather than applied as-is

#### Scenario: Resetting a setting

- **WHEN** a user resets a setting
- **THEN** it returns to its documented default

#### Scenario: Searching settings

- **WHEN** a user searches Settings
- **THEN** matching settings are found and can be edited, with preview where appropriate

### Requirement: Server authority and device overrides

Server values SHALL remain authoritative for shared state. An explicitly classified device override SHALL win only in that device's effective read; the dictation microphone device is currently the only such override. Host, transient, and unknown values SHALL be ignored and SHALL NOT be persisted into the server snapshot.

#### Scenario: Device override applied

- **WHEN** a device has an explicitly classified device override such as the dictation microphone device
- **THEN** that value wins in that device's effective read only

#### Scenario: Unknown value offered

- **WHEN** a host, transient, or unknown value is offered for the server snapshot
- **THEN** it is ignored and not persisted

### Requirement: Configurable settings surface

Users SHALL be able to manage server-owned shell profiles and terminal launch, including server and project defaults, structured arguments and environment, discovered profile availability, and new-terminal cwd policy. They SHALL also configure xterm appearance, scrolling, accessibility, paste and cursor behaviour, theme and tab hue, file defaults, sidebar defaults, and shortcut bindings.

#### Scenario: Configuring shell launch

- **WHEN** a user edits shell profile settings
- **THEN** server and project defaults, structured arguments and environment, discovered profile availability, and new-terminal cwd policy are configurable

#### Scenario: Configuring appearance and input

- **WHEN** a user opens Settings
- **THEN** xterm appearance, scrolling, accessibility, paste and cursor behaviour, theme and tab hue, file defaults, sidebar defaults, and shortcut bindings are configurable

### Requirement: Desktop diagnostics category

Settings SHALL list a **Diagnostics** category under each server that offers `server-diagnostics.v1`, in Terminay Desktop and browser hosts alike, with one **Diagnostics** switch that changes that server's setting. Its description SHALL say that connected phones and browsers report their layout and that Terminay Desktop also records its own performance, and the page SHALL name the folder the server writes to. This device SHALL NOT list a Diagnostics category.

#### Scenario: Desktop diagnostics toggle

- **WHEN** a user turns on Diagnostics under a server
- **THEN** that server's setting changes and no other server's does

#### Scenario: Browser host

- **WHEN** Settings is opened on a phone
- **THEN** the server's Diagnostics category is present and usable

#### Scenario: This device

- **WHEN** a user selects This Mac in Settings
- **THEN** no Diagnostics category is listed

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

The Command bar SHALL search built-in commands, saved macros, workflow templates, and places. While the active panel is a terminal whose workflow is unfinished, **Resume workflow** SHALL be listed above every workflow template. Built-ins SHALL honour the active panel and project requirement and SHALL display user-configured shortcuts when the primary pointer is not coarse. Commands that act on the workspace view rather than a panel, including **Show tabs**, SHALL remain available when no panel or project is active.

Places SHALL be Home's sections and every project, tab, and agent of every attached connection, every bot of every connection that serves bots, and every automation of every connection that serves automations. Place matching SHALL be case-insensitive substring matching over names, SHALL rank a match at the start of a name or word above one elsewhere, and SHALL return nothing for an empty search, so that the Command bar opens showing commands, macros, and workflows alone. Results SHALL be grouped, with commands, macros, and workflows first and then places by kind — sections, projects, tabs, agents, bots, automations — each kind bounded. Choosing a place SHALL go to it: a section opens as a Home tab, a project or tab is activated as a dashboard row is, an agent as a dashboard agent is, a bot opens its chat tab in Home as its row in Home's sidebar does, and an automation opens in its Home tab. With more than one connection attached, a place SHALL name the server it belongs to.

The Command bar SHALL open whichever view is selected, including Home and a window that holds no project. A command that requires a project SHALL be left out of the results when no project is in front: while Home is selected, and when the window holds no project.

The Command Bar SHALL use the active appearance's secondary text colour for the search prompt and supporting labels. The empty prompt SHALL have a contrast ratio of at least 4.5:1 against the search surface in light and dark appearance.

The Command Bar SHALL fit inside the overlay gutters as the viewport narrows. The search field and dismiss control SHALL fit on one row. The primary pointer SHALL determine the presentation at every width.

For a coarse primary pointer, the dismiss control SHALL show **Close** in a target at least 44 CSS pixels wide and high. Descriptions SHALL wrap as needed. The per-command shortcuts, selected-row Enter hint and keyboard footer SHALL be hidden. For a fine primary pointer or a device without a pointing device, the Esc keycap, available per-command shortcuts, selected-row Enter hint and keyboard footer SHALL be visible. Keyboard handling SHALL follow the existing Command Bar IME requirement for every pointer type.

#### Scenario: Searching the Command Bar

- **WHEN** a user with a fine primary pointer searches the Command bar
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

#### Scenario: An empty prompt in both appearances

- **WHEN** a user opens the Command Bar on Home with an empty search in dark or light appearance
- **THEN** the search prompt has at least 4.5:1 contrast against the search surface

#### Scenario: Touch at phone width

- **WHEN** a user opens the Command Bar on a 390 CSS pixel wide touch display
- **THEN** long descriptions wrap, keyboard-only hints are hidden, and the dismiss button reads Close
- **AND** tapping Close after typing a query closes the bar without running a command

#### Scenario: Using the keyboard on desktop

- **WHEN** a user opens the Command Bar with a fine primary pointer
- **THEN** the Esc keycap, available shortcuts and keyboard footer are visible
- **AND** arrow keys move the selection, Enter runs it, and Escape closes the bar

#### Scenario: Wider touch display and narrower mouse window

- **WHEN** a coarse-pointer user opens the Command Bar on a wide display or a mouse user opens it in a narrow window
- **THEN** each sees the labels and hints for their pointer type
- **AND** outside IME composition, the arrow keys, Enter and Escape work with either pointer

### Requirement: Semantic secondary-route presentation

The server-bundled UI SHALL request semantic secondary-route presentation. When its negotiated `nativeWindows` capability is present, Desktop SHALL open dedicated native windows for settings — including its Extensions section — macros, and recordings, and SHALL use modal editing only for tab and project editing. Browser hosts and compatible Desktop shells without that capability SHALL present the same routes in-page with route or editing semantics appropriate to the viewport.

#### Scenario: Desktop with native windows

- **WHEN** the Desktop host negotiates the `nativeWindows` capability
- **THEN** settings, macros, and recordings open as dedicated native windows and only tab and project editing use modals

#### Scenario: Host without native windows

- **WHEN** a browser host or a Desktop shell without that capability requests the same routes
- **THEN** they are presented in-page with route or editing semantics appropriate to the viewport

### Requirement: Application menu presentation

Native menus, macOS and Linux integration, external links, reveal actions, and application lifecycle SHALL be coordinated by Electron. Browser hosts SHALL provide a visible in-page menu bar for File, Edit, View, and Help so shared commands remain discoverable without native application menus. Host capability negotiation SHALL select exactly one application-menu presentation: Desktop SHALL use its native menu and the shared renderer SHALL NOT render the browser menu bar, while browser hosts SHALL render the in-page menu. On macOS, project controls SHALL respect the native title-bar and traffic-light inset and SHALL NOT overlap either native chrome or an in-page menu.

#### Scenario: Desktop workspace menus

- **WHEN** a Desktop workspace renders
- **THEN** it has one native application menu and no in-page File/Edit/View/Help bar

#### Scenario: Browser workspace menus

- **WHEN** a browser workspace renders
- **THEN** it has the in-page menu bar and no native-only commands

#### Scenario: macOS chrome insets

- **WHEN** a macOS workspace renders project controls
- **THEN** they respect the native title-bar and traffic-light inset and overlap neither native chrome nor an in-page menu

### Requirement: macOS smart paste in the terminal

In a macOS Desktop terminal, **Cmd+V** SHALL use the bound Electron smart-paste route rather than renderer Clipboard API read permission. It SHALL insert copied file paths or text directly and SHALL materialize an image-only clipboard item as a temporary PNG whose shell-escaped path is inserted. This capability SHALL be available only during an active user gesture. Browser terminals SHALL retain their exact-origin text paste route.

#### Scenario: Pasting text or a file path

- **WHEN** a user presses Cmd+V in a macOS Desktop terminal with text or a file path on the clipboard
- **THEN** the value is inserted through the Electron smart-paste route

#### Scenario: Pasting an image

- **WHEN** the clipboard holds only an image
- **THEN** it is materialized as a temporary PNG and its shell-escaped path is inserted

#### Scenario: No active user gesture

- **WHEN** no active user gesture is in progress
- **THEN** the smart-paste capability is unavailable

#### Scenario: Browser terminal paste

- **WHEN** a user pastes into a browser terminal
- **THEN** the exact-origin text paste route is used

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

### Requirement: Application close confirmation

Closing Terminay SHALL proceed immediately when every terminal is at its shell prompt. If any terminal in any open project has a non-shell foreground process, Desktop SHALL report the affected terminal count and ask whether to **Quit Terminay** or **Keep running**. **Keep running** SHALL be the default and cancel action. One accepted quit SHALL NOT ask about running terminals again; only unsaved Settings edits may still be asked about.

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

### Requirement: Update availability checks

The desktop host SHALL check for a newer release of its selected update
channel when it starts and at least once an hour afterwards. When a build can
install updates in place, it SHALL download a newer release in the background
and surface it only once the download is complete and verified. On macOS,
readiness also requires successful preparation by the native updater. When it cannot,
it SHALL surface that a newer release exists and link to its release page, and
download nothing. A failed check or download SHALL be reported without
disrupting the workspace, and SHALL be retried at the next check.

#### Scenario: Update available

- **WHEN** a packaged macOS build, or a Linux build running from a writable
  AppImage, finds a newer release on its channel
- **THEN** the release is downloaded in the background without prompting
- **AND** the title-bar update action appears only after the download has been
  verified

#### Scenario: Update available on a build that cannot install in place

- **WHEN** an unpackaged build, or a Linux build that is not a writable
  AppImage, finds a newer release
- **THEN** the title-bar update action names the new version and opens its
  release page
- **AND** nothing is downloaded

#### Scenario: Check fails

- **WHEN** the release feed or a download is unreachable or malformed
- **THEN** no update action is shown for that attempt and the workspace is
  unaffected
- **AND** the next scheduled check tries again

### Requirement: macOS update readiness

Desktop SHALL wait for successful native preparation before offering Restart to
update for a macOS payload or restarting for an Install latest request. A native
preparation failure SHALL be reported while the workspace continues running.

#### Scenario: macOS prepares a downloaded update

- **WHEN** the macOS update ZIP has downloaded and the native updater is still
  preparing the application
- **THEN** Desktop continues running and does not offer Restart to update for
  that payload
- **AND** successful native preparation makes the update ready

#### Scenario: macOS rejects a downloaded update

- **WHEN** the macOS native updater rejects a downloaded update
- **THEN** Desktop reports the error, the restart request is unavailable for
  that payload, and the workspace continues running
- **AND** an Install latest request for that payload does not restart Desktop
- **AND** the next successful native preparation can make an update ready

#### Scenario: Rechecking a prepared macOS update

- **WHEN** a check reuses the downloaded ZIP for an update the native updater
  already prepared successfully
- **THEN** the update stays ready while the native updater rechecks it

#### Scenario: Changing channels during native preparation

- **WHEN** the user changes the update channel while macOS is preparing an
  update
- **THEN** Desktop checks the newly selected channel after that preparation
  completes or fails

### Requirement: Settings classification by authority

Server-owned workspace state SHALL classify settings by authority: server settings for shells, workspace behaviour, files and Git, recordings, agents, AI, macros, secrets, exposure, and the Home overview layout; connection-host settings for remembered server metadata, native window geometry, and inherently device-specific behaviour; and transient client state that is not persisted as product configuration.

#### Scenario: Classifying a setting

- **WHEN** a setting is persisted
- **THEN** it is stored in its declared server, connection-host, or transient scope

#### Scenario: Home overview layout is a server setting

- **WHEN** a user changes the Home overview layout
- **THEN** it is stored as a server setting of the server the window is working in, and is not reachable through MCP settings tools

### Requirement: Desktop host ownership

Terminay Desktop SHALL own native menus, windows, updater, clipboard, dialogs, and OS credential storage. Shared settings, recordings, and edit components SHALL be able to render as native auxiliary windows on Desktop or in-page routes on web.

#### Scenario: Shared component presentation

- **WHEN** a shared settings, recordings, or edit component renders
- **THEN** it appears as a native auxiliary window on Desktop or an in-page route on web

### Requirement: Server settings client boundary

The shared terminal-settings hook SHALL read and observe server settings through the transport-neutral `SettingsClient` held for the connection whose server is selected. The host bridge SHALL NOT answer or translate server settings operations. Shared components SHALL NOT subscribe to preload events directly. No terminal-settings preload global or snapshot adapter SHALL exist, and a missing settings authority on the selected connection SHALL be reported as unavailable rather than falling back to device-local settings or to another connection.

#### Scenario: Reading server settings

- **WHEN** a shared component reads or observes server settings
- **THEN** it uses the `SettingsClient` of the connection whose server is selected

#### Scenario: Settings authority missing

- **WHEN** the selected server's settings authority is unavailable
- **THEN** the condition is reported as unavailable and no device-local fallback is used

#### Scenario: Another connection is not a fallback

- **WHEN** the selected connection cannot answer a settings operation
- **THEN** the operation is not retried on any other attached connection

### Requirement: Secret storage and vault disclosure

API keys and other secrets SHALL use the appropriate server or client vault and SHALL NOT be returned as plaintext after being saved. Settings that enable integrations SHALL describe their data exposure and SHALL remain opt-in where they capture or transmit content. The server vault SHALL report only lock and availability state, revision, and secret metadata — identifier, label, configured state, and version. Set, replace, test, delete, and key-rotation operations SHALL run inside the server vault. A secret SHALL be available to server code only through a scoped callback and SHALL NOT be part of a settings snapshot, protocol response, or diagnostic record.

#### Scenario: Reading a saved secret

- **WHEN** a client reads vault state after a secret is saved
- **THEN** it receives only lock and availability state, revision, and secret metadata, never plaintext

#### Scenario: Integration disclosure

- **WHEN** a setting enables an integration that captures or transmits content
- **THEN** it describes its data exposure and remains opt-in

### Requirement: Vault operation boundaries

Vault set, replace, test, delete, and rotation operations SHALL be revisioned and SHALL expose only metadata. `restartLock` SHALL be an explicit host lifecycle boundary. Adapter and decryption failures SHALL be converted to bounded operation codes without forwarding paths, provider messages, or plaintext.

#### Scenario: Vault operation performed

- **WHEN** a set, replace, test, delete, or rotation operation runs
- **THEN** it is revisioned and returns only metadata

#### Scenario: Adapter or decryption failure

- **WHEN** a vault adapter or decryption failure occurs
- **THEN** it is converted to a bounded operation code without forwarding paths, provider messages, or plaintext

### Requirement: Setting propagation and accelerator validation

A setting change SHALL reach every affected open renderer predictably. Server setting changes SHALL be revisioned and SHALL reach every authorized connected client without exposing secret values. Keyboard accelerators SHALL reject reserved and invalid combinations and SHALL NOT conflict with text entry unexpectedly. Desktop actions SHALL preserve window, project, and session boundaries.

#### Scenario: Setting changed

- **WHEN** a server setting changes
- **THEN** the change is revisioned and reaches every affected open renderer and authorized connected client without exposing secret values

#### Scenario: Reserved accelerator

- **WHEN** a user binds a reserved or invalid key combination
- **THEN** the binding is rejected

### Requirement: Extensions presentation in Settings

Extensions SHALL appear within the ordinary Settings navigation, and all extension commands SHALL focus that section rather than creating an Extensions-only modal. Remote Control SHALL open as a reusable management window consistent with Settings, Macros, and Recordings on Desktop, and as the equivalent shared in-page route on web.

#### Scenario: Extension command invoked

- **WHEN** any extension command is invoked
- **THEN** the Settings window focuses its Extensions section and no Extensions-only modal is created

#### Scenario: Management window reuse

- **WHEN** Remote Control is invoked repeatedly on Desktop
- **THEN** the same reusable management window is focused, consistent with Settings, Macros, and Recordings

### Requirement: Embedded Desktop AI bridge error fidelity

Embedded Desktop AI metadata failures SHALL cross the authenticated server bridge as bounded, user-facing provider errors. The bridge SHALL NOT expose raw provider stdout or stderr and SHALL NOT collapse actionable errors into an opaque command-dispatch failure.

#### Scenario: Provider failure on embedded Desktop

- **WHEN** an AI metadata request fails on embedded Desktop
- **THEN** a bounded, user-facing provider error crosses the authenticated server bridge
- **AND** no raw provider stdout or stderr is exposed and the error is not collapsed into an opaque command-dispatch failure

### Requirement: Server ownership of AI and dictation capabilities

AI model discovery, dictation credentials, Parakeet runtime management, and transcription SHALL belong to the selected Terminay Server. The renderer MAY use the browser media API to capture microphone audio, but Desktop SHALL expose no feature-aware AI or dictation preload global and SHALL own no provider fallback.

#### Scenario: Renderer capability scope

- **WHEN** dictation or AI features run
- **THEN** the renderer only captures microphone audio through the browser media API
- **AND** model discovery, credentials, Parakeet runtime management, and transcription run on the selected server

#### Scenario: No Desktop provider fallback

- **WHEN** a server AI or dictation capability is unavailable
- **THEN** Desktop provides no preload global and no provider fallback

### Requirement: Web route parity for menu and editing actions

Web menu actions and tab or project double-click or long-press editing SHALL open the in-page settings, macros, recordings, or edit-tab route instead of doing nothing when native windows are unavailable.

#### Scenario: Editing a tab on web

- **WHEN** a user double-clicks or long-presses a tab or project on the web host
- **THEN** the in-page edit-tab route opens

#### Scenario: Web menu action without native windows

- **WHEN** a web menu action targets settings, macros, or recordings
- **THEN** the corresponding in-page route opens rather than no-oping

### Requirement: Settings and Extensions surfaces select a server

The Settings surface, including its Extensions section, SHALL carry a server
selector listing every attached connection. It SHALL default to the server that
owns the active project tab, and it SHALL present the settings, secrets, and
extension inventory of exactly the selected server. Values from two servers SHALL
NEVER be merged, summed, or shown as one list, and a change SHALL be committed
only on the selected server. Selecting a connection that is unavailable or
incompatible SHALL show that connection's state instead of settings. The
Import & Export category SHALL be the one category that does not follow the
selector. It SHALL show every attached server in its own column. Each column
SHALL be read through that server's own connection, and each write SHALL be
committed through that server's own connection. No value SHALL be merged across
columns.

#### Scenario: Default selection

- **WHEN** the user opens Settings while a project of an attached server is active
- **THEN** the server selector starts on that server and shows its settings

#### Scenario: Switching servers

- **WHEN** the user selects another attached connection
- **THEN** the surface shows only that server's settings and extensions, and no
  value from the previous server remains visible

#### Scenario: Editing applies to one server

- **WHEN** the user changes a setting while a server is selected
- **THEN** the change is committed on that server alone and no other attached
  server's settings change

#### Scenario: Selected connection is unavailable

- **WHEN** the selected connection is offline or incompatible
- **THEN** the surface reports that connection's state and sends it no settings
  operation

#### Scenario: Import & Export ignores the selector

- **WHEN** the user opens the Import & Export category with three servers attached
- **THEN** it shows a column for each of the three servers whichever server the selector names, and the selector is not shown for that category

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
- **THEN** a chrome control opens the Command bar without any keystroke

### Requirement: Editing commands

Tab editing and project editing SHALL be first-class application commands. **Edit active tab** SHALL open the editor for the terminal, file, or folder tab in front, and **Edit active project** SHALL open the editor for the project in front. Both SHALL be searchable in the Command bar, SHALL appear in the Desktop application menu and in the browser host's in-page menu, and SHALL be rebindable in the shortcut settings surface like every other command, with no default accelerator. Each SHALL open the same editor its direct gesture opens, in the current host's auxiliary-route presentation, so an editor is never reachable by gesture alone.

#### Scenario: Editing the tab in front
- **WHEN** a user invokes **Edit active tab** with a tab in front
- **THEN** that tab's editor opens, the same editor a double-click or long-press on it opens

#### Scenario: Editing the project in front
- **WHEN** a user invokes **Edit active project** with a project in front
- **THEN** that project's editor opens, the same editor a long press on its switcher heading opens

#### Scenario: Nothing in front
- **WHEN** a user invokes **Edit active tab** with no tab in front
- **THEN** no editor opens and the workspace reports that a tab must be open first

#### Scenario: Searchable in the Command Bar
- **WHEN** a user searches the Command bar for either command
- **THEN** it is returned with its user-configured shortcut shown

### Requirement: In-page menu commands do not depend on a binding

A host that draws its application menu in page SHALL invoke a command by naming it, not by synthesising the keystroke its accelerator would produce. A command that ships with no default binding SHALL therefore be invocable from that menu, and SHALL reach the same dispatch the Desktop native menu and the accelerator reach.

A command row SHALL show its configured platform shortcut and expose it to assistive technology. An unbound row SHALL omit both hints.

#### Scenario: An unbound command in the in-page menu
- **WHEN** a user selects an in-page menu entry for a command that has no accelerator bound
- **THEN** the command runs and the entry exposes no visual or accessibility shortcut hint

#### Scenario: One dispatch for every route
- **WHEN** a command is invoked from the in-page menu, the native menu, or its accelerator
- **THEN** all three reach the same command dispatch

#### Scenario: A rebound command in the in-page menu
- **WHEN** a user changes a command's shortcut and assigns its former shortcut to a different command
- **THEN** the original command's menu entry shows its new shortcut, exposes it to assistive technology, and selecting it runs the original command

### Requirement: Verified in-place update installation

A downloaded update SHALL be installed only after its SHA-512 digest matches
the digest in the channel's published update metadata. On macOS, the update
SHALL be installed only if its code signature satisfies the designated
requirement of the running application. Update metadata and payloads SHALL be
fetched over HTTPS from the project's GitHub releases only.

The title-bar action for a downloaded update SHALL read **Restart to update**
and name the version. Choosing it SHALL quit Terminay without the application close confirmation,
keep retained terminal sessions running, install the update, and relaunch on successful installation. A ready update
SHALL be installed when the user next quits Terminay.

#### Scenario: Restart to update

- **WHEN** the user chooses Restart to update
- **THEN** Terminay quits without the application close confirmation, keeping
  retained terminal sessions running
- **AND** relaunches as the downloaded version

#### Scenario: Update installed on quit

- **WHEN** an update has been downloaded and the user quits Terminay without
  choosing Restart to update
- **THEN** the update is installed and the next launch runs the new version

#### Scenario: Digest mismatch

- **WHEN** a downloaded payload does not match the published SHA-512 digest
- **THEN** it is discarded, no update action is shown, and it is never
  installed

### Requirement: Desktop finishes quitting when an update cannot install

If the installer fails or does not initiate the final quit within five seconds
of the handoff, Desktop SHALL finish quitting normally. Desktop SHALL NOT retry
an attempted installation during the same quit.

#### Scenario: Installer fails after graceful shutdown

- **WHEN** the installer reports an error or throws during the final update
  handoff
- **THEN** Desktop finishes quitting normally without another user action or
  install attempt

#### Scenario: Installer does not quit

- **WHEN** the installer neither reports an error nor causes Electron to quit
  within five seconds of the handoff
- **THEN** Desktop attempts an ordinary quit
- **AND** a repeated quit during the wait also exits without another install
  attempt

#### Scenario: Installer initiates the final quit

- **WHEN** the installer causes Electron to quit within the deadline
- **THEN** Desktop completes that quit without an additional fallback quit

### Requirement: Release notes for an available update

When an update is available, the user SHALL be able to open a **What's new**
dialog from the update action. On the stable channel, the dialog SHALL list the
release notes of every stable release newer than the installed version, up to
and including the available one, newest first, each headed by its version and
linking to its release page. On the beta channel, it SHALL show the notes
published with the available beta build. Release notes SHALL be rendered from
Markdown into sanitized HTML with no script, no inline event handlers, no
remote resource loads, and links that open in the system browser.

#### Scenario: Several releases behind

- **WHEN** the installed version is two stable releases behind the available
  one
- **THEN** What's new shows both releases' notes, newest first

#### Scenario: Notes cannot be fetched

- **WHEN** the release notes cannot be retrieved
- **THEN** the dialog says so and links to the release page, and the update
  can still be installed

### Requirement: Update channel setting

Update channel SHALL be a device setting with the values **Stable** (the
default) and **Beta**. Stable follows tagged releases. Beta follows the rolling
`main` prerelease, whose versions are the next stable version with a `beta`
prerelease component. Changing the channel SHALL take effect at the next check,
which starts immediately. Changing channel SHALL NOT install a lower version
than the one running; the installation stays where it is until its new channel
publishes something newer.

#### Scenario: Opt in to beta

- **WHEN** the user selects the Beta update channel
- **THEN** an update check against the rolling `main` prerelease starts
  immediately

#### Scenario: Return to stable from a newer beta

- **WHEN** a Beta installation running a version newer than the latest stable
  release switches to Stable
- **THEN** no update is offered until a stable release newer than the running
  version is published

### Requirement: Manual update check

The desktop Help menu SHALL offer **Check for updates**. Choosing it SHALL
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
  updates after a newer release was published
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

- **WHEN** the user chooses Check for updates while a check is in flight
- **THEN** no second check starts and the dialog reports the running check's
  outcome

### Requirement: Beta channel follows stable releases

On the Beta update channel, an update check SHALL consider both the rolling
`main` prerelease and the latest stable release, and SHALL offer whichever has
the higher version by semantic-version precedence, provided it is newer than
the running version. A stable release offered on the Beta channel SHALL be
downloaded, verified, and installed exactly as it is on the Stable channel; its
What's new SHALL list the stable release notes newer than the installed version,
and its release link SHALL open the tagged release page. Offering a stable
release SHALL NOT change the update channel setting. When only one of the two
sources can be read, the check SHALL proceed with that source; the check fails
only when neither can be read.

#### Scenario: Stable release newer than the latest beta

- **WHEN** a Beta installation runs 5.8.0-beta.14, the rolling prerelease is
  5.8.0-beta.15, and the latest stable release is 5.8.0
- **THEN** 5.8.0 is offered
- **AND** What's new shows the stable release notes and links to the 5.8.0
  release page

#### Scenario: Beta newer than the latest stable release

- **WHEN** the rolling prerelease is 5.9.0-beta.3 and the latest stable release
  is 5.8.0
- **THEN** 5.9.0-beta.3 is offered with the notes published with that beta build

#### Scenario: Beta resumes after a stable release

- **WHEN** a Beta installation running stable 5.8.0 checks after `main`
  publishes 5.9.0-beta.1
- **THEN** 5.9.0-beta.1 is offered
- **AND** the update channel setting is still Beta

#### Scenario: Neither source is newer

- **WHEN** both the rolling prerelease and the latest stable release are at or
  below the running version
- **THEN** no update is offered and nothing is downloaded

#### Scenario: One source unreachable

- **WHEN** the stable release metadata cannot be read and the rolling
  prerelease is newer than the running version
- **THEN** the rolling prerelease is offered
- **AND** the check is not reported as failed

#### Scenario: Both sources unreachable

- **WHEN** neither source can be read
- **THEN** the check is reported as failed without disrupting the workspace and
  is retried at the next check

### Requirement: About window

Desktop SHALL offer **About Terminay**, in the application menu on macOS and in
the Help menu on Windows and Linux. It SHALL open a Terminay About window, not
the native About panel. The window SHALL show the Terminay logo, name, and
running version, and a restrained abstract artwork in the loading-indicator
colours that stops moving when the system asks for reduced motion. It SHALL say
Terminay is made by Mark Wylde and is open source under the GNU AGPL, version 3.0
or later. It SHALL link to terminay.com, to the source repository at
github.com/markwylde/terminay, and to the licence. The window SHALL run no
script and have no preload. It SHALL open only those links, in the default
browser, and SHALL NOT navigate itself. Only one About window SHALL be open at a
time.

#### Scenario: Opening About

- **WHEN** the user chooses About Terminay
- **THEN** the Terminay About window opens showing the running version, the
  author, the AGPL licence, and links to terminay.com and the GitHub repository

#### Scenario: Following a link

- **WHEN** the user clicks the terminay.com, repository, or licence link
- **THEN** it opens in the default browser and the About window stays as it was

#### Scenario: Unexpected navigation

- **WHEN** the About window is asked to open or navigate to any other URL
- **THEN** nothing opens and the window does not navigate

#### Scenario: About already open

- **WHEN** the user chooses About Terminay while the About window is open
- **THEN** the open window is focused and no second window opens

#### Scenario: Reduced motion

- **WHEN** the system asks for reduced motion
- **THEN** the artwork is shown without movement

### Requirement: Browser About

A browser host's in-page Help menu SHALL offer **About Terminay**. It SHALL open
a dialog over the workspace showing the same About document as the Desktop
window, with the running version of the served UI. The document SHALL run no
script, SHALL open its links only in a new browser tab, and SHALL NOT navigate
the workspace page. Escape, the close control, or a click outside the dialog
SHALL close it.

#### Scenario: Opening About in a browser

- **WHEN** the user chooses Help, About Terminay in a browser
- **THEN** the About dialog opens showing the version, the author, the AGPL
  licence, and links to terminay.com and the GitHub repository, and Settings
  does not open

#### Scenario: Following a link in a browser

- **WHEN** the user clicks a link in the browser About dialog
- **THEN** it opens in a new tab and the workspace page stays as it was

### Requirement: Change-driven desktop settings reads

Terminay Desktop SHALL serve its device-local settings from a cached parsed
value and SHALL refresh that value from change notification rather than by
re-reading the backing files on each access. A write issued by Desktop itself
SHALL invalidate the cache as part of that write, so a read taken immediately
afterwards observes the written value without waiting for a notification. When
no change notification is active for those files, Desktop SHALL read them on
every access rather than serve a value it cannot know to be current. A cached
value SHALL be indistinguishable from a fresh read: the same settings, the same
defaults when a file is absent or malformed.

#### Scenario: Repeated reads while nothing changes

- **WHEN** Desktop reads its device-local settings repeatedly and no settings
  file has changed
- **THEN** the settings are served from the cached value
- **AND** the backing files are not re-read for each access

#### Scenario: Settings file edited outside the app

- **WHEN** a device-local settings file is changed by something other than
  Desktop
- **THEN** the change notification invalidates the cache
- **AND** the next read observes the changed settings

#### Scenario: Desktop writes its own settings

- **WHEN** Desktop writes device-local settings
- **THEN** the cache is invalidated as part of that write
- **AND** a read taken immediately afterwards observes the written settings

#### Scenario: No change notification available

- **WHEN** change notification for the settings files cannot be established or
  has failed
- **THEN** Desktop reads the settings files on every access
- **AND** no cached value is served

### Requirement: Native menu bar only on project windows

On Windows and Linux, Terminay Desktop SHALL attach the native application menu only to project-host workspace windows. On Linux a project-host window SHALL show it as a menu bar. On Windows, where Terminay draws the title bar, a project-host window SHALL reach the same menu from its title-bar menu button and from a bare Alt press. Every other Desktop window SHALL have no native menu. That includes auxiliary settings, macros, recordings and edit windows, terminal pop-out windows, and transient helper windows. This SHALL hold for the whole life of each window, including after the application menu is rebuilt because settings or keyboard shortcuts changed. A window with no menu SHALL still dispatch configured application keyboard shortcuts and the terminal copy accelerator. On macOS, the single global application menu SHALL be unchanged.

#### Scenario: Project window shows the menu bar

- **WHEN** a project-host workspace window opens on Linux
- **THEN** it shows the native Terminay, Edit, View, Window and Help menu bar

#### Scenario: Project window on Windows reaches the menu

- **WHEN** a project-host workspace window opens on Windows
- **THEN** its title bar has a menu button that opens the native application menu, with the same menus Linux shows in its menu bar

#### Scenario: Settings window has no menu bar

- **WHEN** the Settings auxiliary window opens on Windows or Linux
- **THEN** it has no native menu bar and no menu button

#### Scenario: Other secondary windows have no menu bar

- **WHEN** a macros, recordings, edit-tab or terminal pop-out window opens on Windows or Linux
- **THEN** it has no native menu bar and no menu button

#### Scenario: Menu rebuild does not re-attach the bar

- **WHEN** a keyboard shortcut or other setting changes while a secondary window is open on Windows or Linux, and the application menu is rebuilt
- **THEN** project-host windows reach the rebuilt menu and the secondary window still has no menu

#### Scenario: Shortcuts in a window without a menu bar

- **WHEN** a configured application shortcut or `Ctrl+Shift+C` is pressed in a secondary window on Windows or Linux
- **THEN** the command or terminal copy is dispatched as it is in a project-host window

#### Scenario: macOS global menu

- **WHEN** any Terminay window is focused on macOS
- **THEN** the single global application menu is shown as before

### Requirement: Application icon notification badge

Terminay Desktop SHALL show the Notifications count on its application icon: on the macOS Dock tile, and on Linux through the launcher count that the desktop's launcher or taskbar reads for the application's desktop entry. The badge SHALL equal the sum, over every open native workspace window, of the number that window's header Notifications control shows, and SHALL follow that number whenever it changes. At zero the icon SHALL carry no badge. A window that closes or reloads SHALL stop contributing until it reports again. Quitting Terminay SHALL leave no badge behind.

Each native window SHALL report only a count for itself, through the closed Desktop host action bound to that window. The host SHALL accept only a non-negative integer within its documented bound and SHALL reject anything else without changing the badge. The report SHALL carry no terminal, project, or server detail.

On a Linux desktop that offers no launcher count, and on any platform without an application icon badge, the icon SHALL remain unbadged and nothing else SHALL change. Browser and installed web clients SHALL NOT report a count.

#### Scenario: Notifications arrive while Terminay is in the background
- **WHEN** three terminals need attention or have finished unviewed and Terminay is not the frontmost application
- **THEN** the application icon shows 3

#### Scenario: A notification is dismissed
- **WHEN** the icon shows 3 and one notification is dismissed or its terminal is viewed
- **THEN** the icon shows 2, matching the header

#### Scenario: The last notification clears
- **WHEN** the header Notifications count reaches zero in every window
- **THEN** the application icon carries no badge

#### Scenario: Notifications in two windows
- **WHEN** one native window's header shows 2 and another's shows 1
- **THEN** the application icon shows 3

#### Scenario: A window with notifications closes
- **WHEN** a native window whose header shows 2 is closed while another window's header shows 1
- **THEN** the application icon shows 1

#### Scenario: Invalid count
- **WHEN** a window reports a count that is negative, fractional, non-numeric, or above the bound
- **THEN** the report is rejected and the badge is unchanged

#### Scenario: Linux desktop without a launcher count
- **WHEN** Terminay runs on a Linux desktop whose launcher does not implement a launcher count
- **THEN** the icon is unbadged and Terminay otherwise behaves the same

#### Scenario: Terminay quits with notifications outstanding
- **WHEN** Terminay quits while the icon shows a count
- **THEN** the icon carries no badge afterwards

### Requirement: Server-authoritative file and macro definitions

File-panel diff-layout changes SHALL use the same settings command facade and SHALL remain server-authoritative across the shared UI hosts. File-extension defaults saved in Settings SHALL be observed by already-mounted Desktop and browser workspaces through that same selected-server client, and the file panel SHALL NOT consult a separate browser-local settings snapshot. Macro definitions and categories SHALL require an explicitly supplied selected-server client; there SHALL be no ambient macro compatibility context or preload-shaped fallback. The macro settings client SHALL expose macro definitions and categories only, and no host SHALL offer it a secret action.

#### Scenario: File-extension default changed

- **WHEN** a file-extension default is saved in Settings
- **THEN** already-mounted Desktop and browser workspaces observe it through the selected-server client

#### Scenario: Macro settings client surface

- **WHEN** the Macros window is given its selected-server client on any host
- **THEN** the client reads, replaces, resets, and observes macro definitions and categories, and exposes no operation that reads, saves, or deletes a secret

### Requirement: Program-set tab titles setting

Settings SHALL offer a **Let programs set tab titles** toggle among the terminal settings. It SHALL be a server setting and SHALL default to on. While it is off, the server SHALL ignore program title sequences and SHALL hold no program title for any terminal, so each terminal shows its named title or its default name. Turning it off SHALL take effect on open terminals without a restart.

#### Scenario: Default

- **WHEN** a server has no stored value for the setting
- **THEN** programs set tab titles

#### Scenario: Turned off with a program title showing

- **WHEN** a user turns the setting off while a tab shows a program title
- **THEN** that tab shows its default name

#### Scenario: Program writes a title while off

- **WHEN** a program writes a title sequence while the setting is off
- **THEN** the tab's title is unchanged and the sequence is not drawn as text

#### Scenario: Named titles while off

- **WHEN** the setting is off and a user renames a tab
- **THEN** the tab shows that name

#### Scenario: Server scope

- **WHEN** a user turns the setting off on one device
- **THEN** every device connected to that server sees program titles stop

### Requirement: Auxiliary windows fit their display and close by shortcut

Terminay Desktop SHALL open each native auxiliary window (Settings, Remote Control, Recordings, Performance Log) no larger than the work area of the display that holds the project window it was opened from, centred in that work area, so its title bar and window controls are on screen. A display with room SHALL show the window at its preferred 1180×820 size. The close-terminal command, from its keyboard shortcut or the Terminal menu, SHALL close a focused auxiliary window. Closing Settings SHALL first save macro and workflow edits that are waiting to be saved, and SHALL ask before closing only when some could not be saved.

#### Scenario: Settings on a small display

- **WHEN** a user opens Settings from a project window on a display whose work area is smaller than 1180×820
- **THEN** the Settings window fits inside that work area and its close button is visible

#### Scenario: Settings from a full-screen window

- **WHEN** a user opens Settings from a full-screen project window on macOS and presses ⌘W
- **THEN** the Settings window closes

#### Scenario: Closing just after typing

- **WHEN** the user types in a macro and closes Settings before it has saved
- **THEN** the edit is stored and Settings closes without a question

#### Scenario: Close shortcut with unsaved macro edits

- **WHEN** Settings holds a macro that cannot be saved and the user presses the close-terminal shortcut
- **THEN** Terminay asks whether to discard the changes before closing Settings

### Requirement: Auxiliary windows reserve the macOS traffic-light band only while it is shown

On macOS, a native auxiliary window, including Settings and the Performance Log, SHALL keep its header below the traffic lights while they are shown, and that header SHALL move the window when dragged. While the window is full screen, when macOS hides the traffic lights, it SHALL NOT reserve that band, and SHALL reserve it again when the window leaves full screen. On Linux and Windows, where a native auxiliary window has an ordinary frame, it SHALL NOT reserve the band.

#### Scenario: Settings in full screen

- **WHEN** Settings is full screen on macOS
- **THEN** its sidebar and content headers start at the top of the window with no empty band above them

#### Scenario: Settings leaves full screen

- **WHEN** Settings leaves full screen on macOS
- **THEN** its headers sit below the traffic lights again

#### Scenario: Performance Log on macOS

- **WHEN** the Performance Log window is open on macOS and not full screen
- **THEN** its title starts below the traffic lights
- **AND** dragging its header moves the window

#### Scenario: Framed window on Linux or Windows

- **WHEN** the Performance Log window is open on Linux or Windows
- **THEN** its header starts at the top of the window with no empty band above it

### Requirement: Updates declare the oldest system they run on

Every macOS update metadata file Terminay publishes, on every channel, SHALL declare the oldest macOS the update runs on, as the Darwin kernel version electron-updater compares with the running system. Publication SHALL fail when that declaration is missing or differs from the supported matrix's macOS floor. A Desktop running on a system below an update's declared floor SHALL keep its installed version, SHALL NOT download or install that update, and SHALL NOT show an update action for it.

#### Scenario: Mac below the floor

- **WHEN** a Desktop on a Mac older than the update's declared floor checks for updates
- **THEN** it does not download or install that update and keeps running its installed version

#### Scenario: Mac at or above the floor

- **WHEN** a Desktop on a supported macOS checks for an update that declares the floor
- **THEN** it updates as it would for any other update

#### Scenario: Metadata without the floor

- **WHEN** a release or beta job produces macOS update metadata without the floor, or with a different floor
- **THEN** publication fails before the metadata becomes visible to installed clients

### Requirement: Windows title-bar menu button

On Windows, a project-host Desktop window SHALL draw a menu button at the left end of its title bar, before the sidebar and home controls. Pressing it SHALL open the native application menu as a dropdown anchored below the button, with every menu and command the application menu holds, including native-only commands. Pressing and releasing Alt with no other key between SHALL open the same dropdown, and pressing Alt or Escape while it is open SHALL close it. A key chord that includes Alt, such as Alt+B sent to a shell, SHALL NOT open the menu. The request to open the menu SHALL carry no command. Main SHALL open its own application menu in the window that asked, so the renderer never names or runs a native command through this path.

#### Scenario: Open the menu from the button

- **WHEN** a user presses the menu button in a Windows project window
- **THEN** the native application menu opens below the button, listing Terminay, Edit, View, Window and Help

#### Scenario: Open the menu with Alt

- **WHEN** a user presses and releases Alt alone in a Windows project window, including while a terminal has focus
- **THEN** the same menu opens, and the terminal receives no input

#### Scenario: An Alt chord is not a menu request

- **WHEN** a user presses Alt+B in a focused terminal on Windows
- **THEN** the terminal receives Alt+B and no menu opens

#### Scenario: Not on other platforms

- **WHEN** a project window opens on macOS or Linux, or in a browser host
- **THEN** no title-bar menu button is drawn

### Requirement: One scrollbar style

Every scrollable surface the shared renderer draws, in Desktop and browser hosts alike, SHALL use one thin scrollbar style with a thumb and no arrow buttons, the same style the terminal's scrollbar uses. No surface SHALL show the platform's default scrollbar arrows, on Windows or any other platform.

#### Scenario: Terminal scrollbar on Windows

- **WHEN** a terminal on Windows has scrollback
- **THEN** its scrollbar shows a thumb and no arrow at either end

#### Scenario: Other panes

- **WHEN** a sidebar, settings page, file viewer or menu list overflows
- **THEN** its scrollbar has the same thin arrowless style as the terminal's

### Requirement: Windows secondary windows have a native frame

On Windows, only a project-host workspace window SHALL draw its own title bar. Settings, Macros, Recordings, edit windows, terminal pop-outs and About SHALL use the ordinary Windows frame, with the system title bar and its minimise, maximise and close buttons above the page, and the page SHALL reserve no band at its top for caption buttons.

#### Scenario: Settings on Windows

- **WHEN** Settings opens on Windows
- **THEN** it has the Windows title bar and caption buttons above its content, and its sidebar and header start at the top of the page with no empty band

#### Scenario: A project window keeps its own title bar

- **WHEN** a project window opens on Windows
- **THEN** its tab row is the title bar, with the caption buttons drawn over its right end

### Requirement: Program clipboard write setting

Settings SHALL offer a **Programs can copy to the clipboard** toggle among the terminal selection settings. It SHALL be a connection-host setting and SHALL default to on. While it is off, a terminal on that device SHALL ignore OSC 52 clipboard writes and SHALL still never draw them as text. Turning it off SHALL take effect on open terminals without a restart.

#### Scenario: Default

- **WHEN** a device has no stored value for the setting
- **THEN** programs in its terminals can copy to its clipboard

#### Scenario: Turned off

- **WHEN** a user turns the setting off and a program then writes an OSC 52 clipboard request
- **THEN** that device's clipboard is unchanged and the sequence is not drawn as text

#### Scenario: Device scope

- **WHEN** a user turns the setting off on one device
- **THEN** another device showing the same terminal still receives the program's copies

### Requirement: Terminal line-feed semantics

The **Convert LF to CRLF** setting SHALL be off by default and SHALL turn on only through an explicit choice by a user or an authorised client. That choice SHALL persist across restarts and later settings changes. While the setting is off, a bare line feed (LF) SHALL move the cursor down one row and keep its column, scrolling at the bottom margin. While it is on, each bare LF SHALL also return the cursor to column 0.

#### Scenario: Raw-mode program positions text after a bare line feed

- **WHEN** Convert LF to CRLF is off and a program writes text, a bare LF, and more text without a carriage return, and the cursor is above the bottom margin
- **THEN** the second text starts on the next row, in the column where the first text ended

#### Scenario: Bare line feed at the bottom margin

- **WHEN** Convert LF to CRLF is off and a program writes a bare LF while the cursor is on the bottom row
- **THEN** the screen scrolls up one line and the cursor keeps its column

#### Scenario: Shell output keeps starting at column zero

- **WHEN** a program in cooked mode writes lines ending in LF and the PTY translates them to CR LF
- **THEN** each line starts at column 0

#### Scenario: Explicit opt-in

- **WHEN** a user turns Convert LF to CRLF on
- **THEN** each bare LF also returns the cursor to column 0

#### Scenario: Opt-in survives restarts and other settings changes

- **WHEN** a user has turned Convert LF to CRLF on and then changes an unrelated setting and restarts Terminay and its server
- **THEN** the setting is still on

#### Scenario: Default

- **WHEN** a server starts with no stored value for Convert LF to CRLF, or a user resets it
- **THEN** the setting is off

### Requirement: Settings is a sidebar page
Settings SHALL be a sidebar page built from the shared parts. From 600px wide its categories SHALL be listed in a sidebar beside the open category. Below 600px it SHALL open on the category list alone unless it was asked for a category or item, and choosing a category SHALL show that category alone with a Back link to the list. Search SHALL sit above the categories and its results SHALL replace the open category, or the category list below 600px.

#### Scenario: A wide window
- **WHEN** Settings is 1280px wide
- **THEN** the categories are in a sidebar and the open category is beside them

#### Scenario: A phone
- **WHEN** Settings is 390px wide and the user chooses "AI"
- **THEN** only the AI settings show, under a header with a Back link to the categories

#### Scenario: Opening Settings on a phone
- **WHEN** a user opens Settings in a 390px window without naming a category
- **THEN** the category list shows, with no category open

#### Scenario: Opening Settings at an item on a phone
- **WHEN** Settings is opened in a 390px window at the macro "Update OS"
- **THEN** the macro "Update OS" shows, under a header with a Back link to Macros

#### Scenario: From the list to a collection on a phone
- **WHEN** a user on the 390px category list chooses Macros
- **THEN** the list of macros shows, under a Back link to the categories

#### Scenario: Searching from the list on a phone
- **WHEN** a user on the 390px category list types "apt-get upgrade" into search
- **THEN** the results show under the search field in place of the categories, and the field keeps focus

#### Scenario: A server that cannot be shown on a phone
- **WHEN** Settings opens in a 390px window on a server that is still connecting
- **THEN** the page saying it is connecting shows, not an empty category list

### Requirement: Settings controls and save status
An on/off setting SHALL be a switch, a setting with fixed options SHALL be the shared choice, and text and number settings SHALL be shared fields. The page header SHALL show whether changes are saved and SHALL hold "Reset to defaults…". A change that fails to save SHALL show a banner naming the setting and the value it went back to.

#### Scenario: Choosing an option
- **WHEN** the user opens "Set title with AI" and picks a provider
- **THEN** the choice closes, shows the provider, and the header says "Saved" once it is stored

#### Scenario: A failed save
- **WHEN** storing a changed setting fails
- **THEN** a banner names the setting and says it went back to its saved value

### Requirement: Every Settings category is built from shared parts in cards
Every Settings category SHALL be built from the shared parts. Each group of settings SHALL have its name above a card that holds its rows, and no label, help, description or empty message SHALL sit on the bare page. A setting with fixed options SHALL be the shared choice, an on/off setting a switch, and states SHALL use the shared status marks. A collection SHALL show one level at a time, as its own requirement states.

#### Scenario: Shell profiles
- **WHEN** the user opens Shell on a server
- **THEN** the defaults, the search and each group of profiles are in cards, and "Default shell profile" is a shared choice

#### Scenario: Nothing to list
- **WHEN** no MCP servers are connected
- **THEN** "No servers are connected." is shown inside the "Connected MCP servers" card

### Requirement: Destructive actions in Settings ask first
An action in Settings that deletes, removes, resets, revokes or uninstalls SHALL ask before it acts, through the shared confirmation unless that action's own requirement specifies its confirmation. The confirmation SHALL name the thing and say what is lost. Cancelling SHALL change nothing. An action that cannot run SHALL be shown off with the reason.

#### Scenario: Deleting a shell profile
- **WHEN** the user chooses "Delete…" from a custom profile's More menu and confirms
- **THEN** the profile is deleted

#### Scenario: A profile in use
- **WHEN** a custom profile is the server default
- **THEN** "Delete…" in its More menu is off and says to choose another default first

### Requirement: Graceful shutdown on quit has a deadline

Once Terminay's quit is accepted and graceful shutdown begins, Desktop SHALL hold the quit for graceful shutdown for at most 15 seconds. If shutdown has not finished by then, Desktop SHALL log that it overran and SHALL stop holding the quit without waiting for the pending steps. When every step finishes in time, Desktop SHALL perform its final quit at once.

#### Scenario: A shutdown step never finishes
- **WHEN** graceful shutdown begins and a step, such as stopping the MCP endpoint or a session holder call, never finishes
- **THEN** Desktop stops holding the quit 15 seconds after graceful shutdown began
- **AND** Desktop logs that graceful shutdown did not finish within the deadline

#### Scenario: Shutdown finishes in time
- **WHEN** every shutdown step finishes before the deadline
- **THEN** Desktop performs its final quit as soon as shutdown finishes, without waiting for the deadline, and no deadline remains pending

### Requirement: Quitting waits for the terminal processes Desktop runs

While graceful shutdown holds the quit, Desktop SHALL wait until every terminal process it runs in its own process has ended and that end has been delivered. This SHALL include the process of a terminal closed just before the quit, and SHALL happen even when shutting down the local server failed. A terminal the session holder keeps SHALL NOT be ended by this wait.

#### Scenario: A shell that ignores SIGTERM
- **WHEN** the person quits while a terminal's shell ignores SIGTERM
- **THEN** no terminal process Desktop started is still running when Desktop exits
- **AND** Desktop exits with code 0

#### Scenario: A terminal closed just before the quit
- **WHEN** a terminal is closed and the person quits before its process has ended
- **THEN** Desktop waits for that process too

#### Scenario: The local server fails to shut down
- **WHEN** shutting down the local server fails during the quit
- **THEN** Desktop still ends the terminal processes it runs and waits for them
- **AND** the failure is still reported

#### Scenario: Terminals the session holder keeps
- **WHEN** the person quits keeping terminals that the session holder runs
- **THEN** those terminals keep running

### Requirement: The wait for terminal processes is bounded

Desktop SHALL hang up a terminal process that is still running once the local server has shut down, and SHALL kill one that has not ended one second later. On Windows, which has no hang-up, it SHALL end the process at once. The wait SHALL end as soon as the last process has ended, and SHALL last at most two seconds.

#### Scenario: A process that ignores the hang-up
- **WHEN** a terminal process has not ended one second after it was hung up
- **THEN** Desktop kills it, and the quit continues once it has ended

#### Scenario: A process that cannot be ended
- **WHEN** a terminal process has not ended two seconds after it was hung up
- **THEN** Desktop stops waiting and the quit continues

#### Scenario: Nothing left to wait for
- **WHEN** no terminal process Desktop started is still running
- **THEN** the quit continues at once

### Requirement: Saved MCP capabilities are forgotten at the shutdown deadline

When the person quits choosing to end terminals and graceful shutdown reaches its deadline, Desktop SHALL stop saving MCP capabilities and SHALL forget those saved for terminals before it stops holding the quit, even if ending the terminals has not finished. Shells the session holder has not yet ended by the deadline MAY keep running; they SHALL NOT regain MCP capabilities on the next start.

#### Scenario: Ending terminals never finishes
- **WHEN** the person quits choosing to end terminals and ending the terminal sessions never finishes
- **THEN** Desktop forgets the MCP capabilities saved for terminals before it stops holding the quit at the deadline
- **AND** a terminal still running when Terminay next starts has no MCP capability restored

#### Scenario: Terminals are kept and a step never finishes
- **WHEN** the person quits keeping terminals running and a shutdown step never finishes
- **THEN** Desktop keeps the saved MCP capabilities when it stops holding the quit at the deadline

### Requirement: Repeated quits during graceful shutdown

While Desktop waits for graceful shutdown within its deadline, a repeated quit SHALL NOT start a second shutdown. Once Desktop has stopped holding the quit, a later quit SHALL NOT be cancelled. Desktop SHALL perform its final quit once per graceful shutdown, even when a step that overran finishes later, and a step that fails after the deadline SHALL still be logged while Desktop is running.

#### Scenario: Quitting again within the deadline
- **WHEN** graceful shutdown is in progress, the deadline has not passed, and the person quits again
- **THEN** Desktop keeps waiting for the one shutdown already running and does not start another

#### Scenario: Quitting again after the deadline
- **WHEN** the deadline has passed while a shutdown step is still pending and the person quits again
- **THEN** that quit is not cancelled

#### Scenario: A late step finishes after the deadline
- **WHEN** a shutdown step that overran the deadline finishes, or fails, after Desktop has stopped holding the quit
- **THEN** Desktop does not perform its final quit a second time
- **AND** a failure is still logged if Desktop has not yet exited

### Requirement: Recorded keyboard shortcuts fire on their exact keys

Where a command is available, its keyboard shortcut SHALL run it when the user
presses that key with exactly the modifiers the shortcut names. Each modifier
SHALL be matched on its own: on macOS Command satisfies `CmdOrCtrl` and
Control satisfies `Ctrl`; on Windows and Linux Control satisfies `CmdOrCtrl`
and the Windows or Super key satisfies `Meta`. A shortcut that names `Meta`
on macOS, or `Ctrl` on Windows and Linux, without `CmdOrCtrl` SHALL NOT
fire there.

#### Scenario: Command and Control together on macOS

- **WHEN** a macOS user records ⌘⌃K for a command and later presses ⌘⌃K
- **THEN** the command runs and the keys do not reach the terminal

#### Scenario: Control and Meta together on Windows or Linux

- **WHEN** a Windows or Linux user records Ctrl+Meta+K for a command and later presses Ctrl+Meta+K
- **THEN** the command runs and the keys do not reach the terminal

#### Scenario: Any recorded combination

- **WHEN** a user records a shortcut holding Command or Meta, Control, or both, with any of Alt and Shift, and later presses the same keys
- **THEN** the command runs

#### Scenario: A shortcut on the plus key

- **WHEN** a user records ⌘⌃+ on macOS, or Ctrl+Meta++ on Windows or Linux, and later presses the same keys
- **THEN** the command runs

#### Scenario: The secondary modifier alone

- **WHEN** a command is bound to `Ctrl+K` and a macOS user presses ⌃K, or it is bound to `Meta+K` and a Windows or Linux user presses Meta+K
- **THEN** the command runs, and it does not run on ⌘K (macOS) or Ctrl+K (Windows and Linux)

#### Scenario: The other platform's spelling

- **WHEN** a command is bound to `Meta+C` and a macOS user presses ⌘C, or it is bound to `Ctrl+C` and a Windows or Linux user presses Ctrl+C
- **THEN** that command does not run and the keys keep their usual meaning

#### Scenario: An extra modifier is held

- **WHEN** a command is bound to `CmdOrCtrl+K` and the user presses ⌘⌃K on macOS or Ctrl+Meta+K on Windows or Linux, or a command is bound to ⌘⌃K and the user presses ⌘⌃⇧K
- **THEN** that command does not run

#### Scenario: A named modifier is missing

- **WHEN** a command is bound to ⌘⌃K and a macOS user presses ⌘K or ⌃K, or it is bound to Ctrl+Meta+K and a Windows or Linux user presses Ctrl+K or Meta+K
- **THEN** that command does not run

### Requirement: Command+Q stays reserved on macOS

On macOS, a shortcut that resolves to Command+Q alone SHALL be treated as
reserved however it is written, including `CmdOrCtrl+Q`, `Meta+Q` and
`CmdOrCtrl+Meta+Q`. A reserved shortcut SHALL NOT run a command from a key
press and SHALL NOT be given to a native menu item.

#### Scenario: Command+Q written with Meta

- **WHEN** a command is bound to `Meta+Q` and a macOS user presses ⌘Q
- **THEN** the command does not run and ⌘Q keeps its system meaning

#### Scenario: Command and Control with Q

- **WHEN** a command is bound to ⌘⌃Q on macOS and the user presses ⌘⌃Q
- **THEN** the command runs, because the shortcut is not Command+Q alone

### Requirement: Shifted symbol shortcuts fire on their key position

A shortcut that names Shift and another modifier with a symbol or digit key
SHALL run its command when the user holds exactly its modifiers and presses
the key in that character's US-layout position, when that key reports its
US-layout shifted character. Other shortcuts SHALL match only on the reported
character. A command matching the reported character SHALL win over one
matching only the key position, except where a native menu claims the keys
first.

#### Scenario: Split horizontally in a web or remote client

- **WHEN** split horizontally keeps its default `CmdOrCtrl+Shift+-` and the user presses ⌘⇧- on macOS, or Ctrl+Shift+- on Windows or Linux, in a web or remote client
- **THEN** the active terminal splits horizontally and the keys do not reach the terminal

#### Scenario: Split vertically in a web or remote client

- **WHEN** split vertically keeps its default `CmdOrCtrl+Shift+\` and the user presses ⌘⇧\ on macOS, or Ctrl+Shift+\ on Windows or Linux, in a web or remote client
- **THEN** the active terminal splits vertically and the keys do not reach the terminal

#### Scenario: A Desktop command without a native menu item

- **WHEN** save active tab is bound to `CmdOrCtrl+Shift+1` and a Desktop user presses ⌘⇧1 on macOS, or Ctrl+Shift+1 on Windows or Linux
- **THEN** the active tab is saved

#### Scenario: A shifted digit shortcut

- **WHEN** a command is bound to `CmdOrCtrl+Shift+1` and the user presses ⌘⇧1 on macOS, or Ctrl+Shift+1 on Windows or Linux
- **THEN** the command runs

#### Scenario: Shift not held

- **WHEN** split horizontally keeps its default `CmdOrCtrl+Shift+-` and the user presses ⌘- on macOS, or Ctrl+- on Windows or Linux
- **THEN** split horizontally does not run

#### Scenario: An extra modifier is held

- **WHEN** split horizontally keeps its default `CmdOrCtrl+Shift+-` and the user presses ⌘⌥⇧- or ⌘⌃⇧- on macOS, or Ctrl+Alt+Shift+- on Windows or Linux
- **THEN** split horizontally does not run

#### Scenario: A shortcut without Shift keeps matching on its character

- **WHEN** a command is bound to `CmdOrCtrl+;` and the user presses Command or Control with a key that reports a different character from the US `;` position
- **THEN** that command does not run

#### Scenario: A key that types another character on this layout

- **WHEN** split horizontally keeps its default `CmdOrCtrl+Shift+-` and a user with a German layout presses ⌘⇧ or Ctrl+Shift on the key in the US `-` position, which reports `?`
- **THEN** split horizontally does not run

#### Scenario: A bare Shift binding

- **WHEN** a command is bound to `Shift+/` and the user types `?`
- **THEN** that command does not run by key position and `?` is typed

#### Scenario: A shortcut recorded on the shifted character

- **WHEN** one command is bound to `CmdOrCtrl+Shift+_`, split horizontally keeps `CmdOrCtrl+Shift+-`, and the user presses ⌘⇧- on macOS or Ctrl+Shift+- on Windows or Linux in a web or remote client
- **THEN** the command bound to `CmdOrCtrl+Shift+_` runs and split horizontally does not

### Requirement: Desktop runs a shortcut once per press

When Desktop's window input handling runs a command for a keyboard shortcut,
it SHALL run it once per press and SHALL NOT run it again for key repeats
while the keys stay held.

#### Scenario: Holding the keys down in Desktop

- **WHEN** a Desktop user holds a command's shortcut down until the key repeats
- **THEN** the command runs once

### Requirement: Command Bar keyboard handling respects IME composition

While an input method editor is composing text in the Command Bar, the Command Bar SHALL leave key events to the input and SHALL NOT run the highlighted command, close the bar, move the highlighted item, or pass the key on to handlers behind the bar that run after its own listener. It SHALL NOT prevent the key's default action, so the IME can commit or cancel the composition. Once composition has ended, Enter SHALL run the highlighted command and Escape SHALL close the bar.

#### Scenario: Enter commits composed text

- **WHEN** a user composing Japanese or Chinese text presses Enter in the Command Bar
- **THEN** no command runs, the Command Bar stays open, and the key's default action is not prevented
- **AND** the key does not reach a key handler behind the bar that runs after the Command Bar's listener

#### Scenario: Escape cancels composition

- **WHEN** a user presses Escape while the Command Bar's input has an active IME composition
- **THEN** the Command Bar stays open and the key's default action is not prevented
- **AND** the key does not close a layer behind the bar that runs after the Command Bar's listener

#### Scenario: Arrow keys stay with the composition

- **WHEN** a user presses ArrowUp or ArrowDown while the Command Bar's input is composing text
- **THEN** the highlighted item does not move and the Command Bar stays open
- **AND** the key's default action is not prevented
- **AND** the key does not reach a key handler behind the bar that runs after the Command Bar's listener

#### Scenario: Keys outside composition

- **WHEN** the Command Bar's input is not composing text and the user presses Enter, Escape, or an arrow key
- **THEN** Enter runs the highlighted command, Escape closes the Command Bar, and the arrows move the highlight

### Requirement: Text fields leave Enter and Escape to IME composition

While an input method editor is composing text in the automation editor, a bot's trigger editor, message editor, bookmark dialog, New bot dialog or thread reply, the project start chooser's search, the Compact Switcher's folder picker, or a design system search field, that field SHALL leave Enter, Escape and the arrow keys to the input method. It SHALL NOT act on them or prevent their default action. Once the composition has ended, each key SHALL act as it does without one.

#### Scenario: Enter commits a candidate in a form that saves on Enter

- **WHEN** a user composing Japanese text in the automation editor's or the bot trigger editor's Name field presses Enter to commit the candidate
- **THEN** nothing is saved, the editor stays open with the text in the field, and the key's default action is not prevented

#### Scenario: Enter commits a candidate in a search that opens on Enter

- **WHEN** a user composing text in the project start chooser's recent-folder search presses Enter
- **THEN** no recent folder is opened and the key's default action is not prevented

#### Scenario: The folder picker leaves Enter, Escape and the arrows to the composition

- **WHEN** a user composing text in the Compact Switcher's folder picker filter presses Enter, Escape, ArrowDown or ArrowUp
- **THEN** no folder is chosen, the highlighted folder does not move, and the picker stays open

#### Scenario: Escape cancels a conversion without closing or clearing

- **WHEN** a user presses Escape to cancel a conversion while composing in the Bot Chat message editor, the bookmark dialog, the New bot dialog, a bot thread's reply field, the bot trigger editor, or a design system search field
- **THEN** the editor, dialog, thread or search stays open with the text typed so far, and nothing behind it closes

#### Scenario: Either composition signal is enough

- **WHEN** a composing key reaches one of these fields with only the standard composing flag, or with only the legacy composition key code
- **THEN** the field treats it as part of the composition and does not act on it

#### Scenario: Keys outside composition

- **WHEN** no composition is in progress and the user presses Enter, Escape or an arrow key in one of these fields
- **THEN** Enter saves, opens or chooses, Escape closes, clears or discards, and the arrows move focus or the highlight, as before

### Requirement: A settings state older than the newest seen is ignored

The shared terminal-settings client SHALL order server settings state by its
revision. A state older than the newest revision already observed SHALL be
ignored, so a read, update, or reset that resolves after a newer change SHALL
NOT replace it. A state with no revision SHALL be applied unchanged without
lowering the newest revision seen, and a read that fails after a newer change
SHALL leave that change in place without a load error.

#### Scenario: Initial read resolves after a newer change

- **WHEN** the selected server publishes a settings change at a newer revision
  while the client's initial settings read is still in flight
- **THEN** the client keeps the newer change and ignores the read's older
  revision

#### Scenario: A write or reset resolves after a newer change

- **WHEN** a settings write or reset resolves at a revision older than a change
  event the client has already applied
- **THEN** the client keeps the newer change and ignores the write's result

#### Scenario: A state with no revision

- **WHEN** a settings state arrives with no revision
- **THEN** it is applied unchanged and does not lower the newest revision seen

#### Scenario: The read fails after a newer change

- **WHEN** the client's settings read fails after a newer change has been
  applied
- **THEN** the newer change stays and no load error is shown over it

### Requirement: Command Bar finds bookmarks

Besides the places Command Bar contents lists, the Command Bar SHALL search the bookmarks of the bots of every attached connection that keeps bookmarks (bot-bookmarks). Bookmarks SHALL be places of their own kind, shown in a group titled **Bookmarks** after Bots and before Automations. A bookmark SHALL match on its name and its excerpt, with the same matching, ranking and bound as other places, and an empty search SHALL return no bookmarks. Each result SHALL be titled as the bookmark is titled, and its detail SHALL name the bot and say whether it is a thread; with more than one connection attached it SHALL also name the server. Choosing a bookmark SHALL close the Command Bar and open the bookmark (bot-bookmarks, Opening a bookmark).

#### Scenario: Find a bookmark by name

- **WHEN** the user types "cache" into the Command Bar and a bookmark is named "Cache bug"
- **THEN** it is listed under Bookmarks, after Bots and before Automations, with its bot named as its detail

#### Scenario: Find an unnamed bookmark by excerpt

- **WHEN** the user types a word from an unnamed bookmark's message
- **THEN** the bookmark is listed under Bookmarks, titled with its excerpt

#### Scenario: Open a bookmark from the Command Bar

- **WHEN** a project is in front and the user chooses a bookmark of a thread reply
- **THEN** the Command Bar closes, Home is selected, the bot's tab is in front, and the reply is highlighted in its open thread

#### Scenario: Empty search

- **WHEN** the user opens the Command Bar without typing
- **THEN** no bookmarks are listed

### Requirement: The Command Bar finds bot messages

Besides its commands and places, the Command Bar SHALL search bot messages once the trimmed text holds two or more characters and at most 256 bytes, over a project, over Home, and in a window with no project. Matches SHALL be listed under **Messages**, a group after every place group, so commands and places always rank above messages.

#### Scenario: Finding a message

- **WHEN** a user types "rollback" into the Command Bar and a bot's message contains it
- **THEN** the message is listed under **Messages**, after every command and place

#### Scenario: Too short to search

- **WHEN** a user types one character, or two spaces, into the Command Bar
- **THEN** no message search is sent and no **Messages** group is shown

#### Scenario: Over Home

- **WHEN** a user searches from the Command Bar while Home is in front
- **THEN** bot messages are listed under **Messages** as over a project

### Requirement: Each server searches its own bots' messages

The Command Bar SHALL search every attached connection that advertises `bots.messages.search.v1` through that server's own search, and SHALL never read a bot's history to search it. A connection without the capability SHALL add no messages and no error.

#### Scenario: An older server

- **WHEN** an attached server does not advertise `bots.messages.search.v1`
- **THEN** no message search is sent to it and no error is shown for it

#### Scenario: A browser client

- **WHEN** a user searches from the Command Bar of a browser client paired with a server
- **THEN** the messages are found through that server's search as on Desktop

### Requirement: The Command Bar searches messages as typing pauses

The Command Bar SHALL search messages after typing pauses and SHALL show only results for the latest text. While a search is outstanding and nothing else matches, it SHALL say it is searching messages rather than that nothing matches.

#### Scenario: Only messages match

- **WHEN** a user types text that matches no command or place and the message search has not answered yet
- **THEN** the Command Bar says it is searching messages, and lists the matches when they arrive

#### Scenario: Typing on

- **WHEN** a user types "roll" and then "rollback" before the first search answers
- **THEN** only the results for "rollback" are listed

### Requirement: A message result says where it is

Each message result SHALL show its snippet with the matched text highlighted, and a detail of who wrote it and where: **You in** the bot's name for the user's message, the bot's name for the bot's own message, and the other bot's name **in** the bot's name for another bot's post. The detail SHALL go on to say when it was posted, as Terminay writes a time, **In a thread** for a reply, and, with more than one connection attached, the server.

#### Scenario: A reply the user wrote

- **WHEN** a result is the user's reply in a thread of bot Ada, posted three hours ago
- **THEN** its detail reads "You in Ada · 3h · In a thread"

#### Scenario: Two servers attached

- **WHEN** two connections are attached and a result is bot Ada's own message on the server named Studio
- **THEN** its detail names Ada, when it was posted, and Studio

### Requirement: More messages and failed searches

A server's results SHALL be one page until **More messages** is chosen, which SHALL add that server's next page and leave the Command Bar open. When the server refuses the cursor, the Command Bar SHALL search that server again from the start. When a server's search fails, the group SHALL hold a row saying messages could not be searched on that server, the other servers' results SHALL stay listed, and choosing the row SHALL search that server again.

#### Scenario: More results

- **WHEN** a search has more matches than one page and the user chooses **More messages**
- **THEN** the next page is added to the **Messages** group and the Command Bar stays open

#### Scenario: A server cannot search

- **WHEN** the message search fails on one attached server
- **THEN** the **Messages** group holds a row saying messages could not be searched on that server, the other servers' results are still listed, and choosing the row searches again

### Requirement: Opening a message result reveals it

Choosing a message SHALL close the Command Bar, select Home, and bring that bot's chat tab to the front, opening it if needed. A top-level message SHALL be scrolled into view and highlighted, loading older history until it is found. A reply SHALL open its thread beside Chat and be scrolled into view and highlighted there, loading older replies until it is found. Choosing the same message again SHALL reveal it again. A message that no longer exists SHALL say so in the chat.

#### Scenario: Opening a top-level message

- **WHEN** a user chooses a top-level message result while a project is in front
- **THEN** the Command Bar closes, Home is selected, that bot's chat tab is in front, and the message is scrolled into view and highlighted

#### Scenario: Opening a reply

- **WHEN** a user chooses a result that is a reply in a thread
- **THEN** that bot's chat tab is in front, the reply's thread is open, and the reply is scrolled into view and highlighted in the thread

#### Scenario: Opening it again

- **WHEN** a user chooses the same message result a second time
- **THEN** the message is scrolled into view and highlighted again

### Requirement: Quitting resolves unsaved Settings edits before shutdown

Once the person has accepted a quit, Desktop SHALL close its native auxiliary windows before graceful shutdown begins, so a Settings window saves macro and workflow edits that are waiting, and asks whether to discard any that could not be saved, while the local server, its terminals, local dictation and the MCP endpoint are still running. A repeated quit while those windows are closing SHALL NOT start another pass or begin shutdown early.

#### Scenario: Waiting edits are saved by a quit
- **WHEN** Settings holds an edit that has not saved yet and the person quits
- **THEN** the edit is stored, no question about it is asked, and graceful shutdown begins after Settings closes

#### Scenario: Discarding edits quits
- **WHEN** Settings holds edits that could not be saved and the person quits and chooses Discard Changes
- **THEN** Settings closes before graceful shutdown begins and Terminay quits

#### Scenario: Nothing unsaved
- **WHEN** no auxiliary window holds unsaved edits and the person quits
- **THEN** the auxiliary windows close without a question and graceful shutdown begins

#### Scenario: Quitting again while Settings is asking
- **WHEN** Settings is asking about unsaved edits during a quit and the person quits again
- **THEN** Desktop asks no second question and begins no shutdown until the first is answered

### Requirement: Keep Editing cancels the quit

When the person chooses Keep Editing for Settings edits that could not be saved during a quit, Desktop SHALL cancel the quit entirely: no shutdown step runs, project windows and terminals stay open, the choice made in any running-terminals question is forgotten, and a Restart to update that started the quit is cancelled. A later quit SHALL ask again and complete.

#### Scenario: Keep editing cancels the quit
- **WHEN** Settings holds a macro edit that cannot be saved and the person quits Terminay and chooses Keep Editing
- **THEN** Terminay stays open with its project windows and Settings still showing the edits
- **AND** the local server and MCP endpoint keep running, so the edits save once they are put right

#### Scenario: Keep editing after choosing to end terminals
- **WHEN** a terminal is running, the person quits choosing Quit and End Terminals, and then chooses Keep Editing in Settings
- **THEN** every terminal keeps running and the next quit asks about running terminals again

#### Scenario: Keep editing during Restart to update
- **WHEN** Settings holds edits that could not be saved, the person chooses Restart to update, and then chooses Keep Editing
- **THEN** Terminay stays open on its current version and Restart to update remains available

#### Scenario: Quitting again after keeping edits
- **WHEN** the person chose Keep Editing on a quit and later quits again choosing Discard Changes
- **THEN** Terminay asks again, then shuts down gracefully and quits

### Requirement: An unanswering auxiliary window cannot hold a quit

While a quit closes auxiliary windows, a window that neither closes nor asks about unsaved edits within 5 seconds, or that has not finished closing 5 seconds after the person chose Discard Changes, SHALL be closed without waiting, and the quit SHALL continue. Time the person spends answering the question SHALL NOT count.

#### Scenario: An auxiliary window does not answer
- **WHEN** the person quits and an auxiliary window has neither closed nor asked within 5 seconds
- **THEN** Desktop closes it without waiting and continues the quit

#### Scenario: The person takes time to answer
- **WHEN** Settings asks about unsaved edits during a quit and the person answers after more than 5 seconds
- **THEN** their answer decides the quit

### Requirement: Install the latest build on the selected channel

The Desktop Updates page SHALL show an **Install latest on <channel>** action,
naming the selected update channel, wherever Terminay Desktop can update itself
in place. The action SHALL name the channel's latest version. On Stable, that
is the latest stable release. On Nightly or Canary, it is whichever of the
channel's rolling prerelease and the latest stable release is higher, as an
update check resolves it. The action SHALL be shown even when that version is
older than the running build. When it equals the running build, the action
SHALL be shown disabled, with the statement that this build is already the
latest on the channel. A development build SHALL show the action disabled,
with the reason that it has no release version.

Choosing the action SHALL open a confirmation that names the running version
and the target version. When the target is older, the confirmation SHALL say so
and SHALL warn that settings and state written by the running build might not
carry over. Nothing SHALL be downloaded until the user confirms. After
confirmation, Terminay SHALL download the target build and show its progress.
Before installing it, Terminay SHALL verify the build exactly as an ordinary
update, then restart into it without the application close confirmation,
keeping retained terminal sessions running.

Only this action SHALL install an older build. Automatic checks, the update
notice, Help > Check for Updates…, and changing the update channel SHALL never
install or offer a build older than the running one.

#### Scenario: Back to stable from a nightly build

- **WHEN** a Desktop running `6.3.0-main.3300.nightly` is on the Stable channel,
  the latest stable release is `6.2.4`, and the user chooses Install latest on
  Stable and confirms
- **THEN** the confirmation names `6.3.0-main.3300.nightly` and `6.2.4` and
  warns that this is an older build
- **AND** Terminay downloads `6.2.4`, verifies it, and relaunches as `6.2.4`

#### Scenario: Newer build on the channel

- **WHEN** a Desktop on Stable runs `6.2.3` and the latest stable release is
  `6.2.4`
- **THEN** Install latest on Stable names `6.2.4` and its confirmation shows no
  downgrade warning

#### Scenario: Already the latest

- **WHEN** the running build is the channel's latest version
- **THEN** the action is shown disabled and says this build is already the
  latest on the channel

#### Scenario: Cancel

- **WHEN** the user dismisses the confirmation
- **THEN** nothing is downloaded and the running build is unchanged

#### Scenario: Switching channel alone never downgrades

- **WHEN** a Desktop running a Nightly build newer than the latest stable
  release switches to Stable and the user does not choose Install latest
- **THEN** no update is offered or installed

#### Scenario: Verification fails

- **WHEN** the downloaded build does not match its published SHA-512 digest
- **THEN** it is discarded, Terminay does not restart, and the Updates page
  reports the failure

### Requirement: Desktop update downloads follow the selected channel

Changing the Desktop update channel SHALL cancel any payload transfer started
for the previous channel before native preparation, and check the latest
selected channel once the updater releases the transfer. Desktop SHALL
withhold cancelled payloads from installation and offers, and SHALL suppress
cancellation errors.
Install latest progress SHALL clear when the channel changes or a different
version completes. Only successful verification and readiness of the confirmed
version on the channel where it was requested SHALL trigger its restart.

#### Scenario: Switch channels during a background download

- **WHEN** Desktop is downloading a Nightly build and the user selects Stable
- **THEN** the Nightly transfer is cancelled and cannot become an installable
  update
- **AND** the user can confirm Install latest on Stable and download the
  confirmed Stable build, with its Stable release link
- **AND** that version becoming ready clears its progress and requests a restart

#### Scenario: The confirmed build differs from the download

- **WHEN** a download completes for a version other than the one confirmed in
  Install latest
- **THEN** Install latest clears its download progress and does not request a
  restart into that build
- **AND** a newer build can become ready as an ordinary update

#### Scenario: The channel changes while macOS is preparing the update

- **WHEN** the ZIP is already with the macOS native updater and the user switches channels
- **THEN** Desktop waits for native preparation to settle before checking the new channel
- **AND** the previous Install latest request does not trigger a restart
- **AND** a preparation failure does not appear as an error on the new channel

### Requirement: Quitting and ending terminals completes every step when one fails

When the person quits Terminay choosing to end terminals, Desktop SHALL end every terminal session, including shells the session holder keeps, then forget the MCP capabilities saved for terminals, then stop the MCP endpoint, remote access and the local server. Each step SHALL be attempted even if an earlier one failed, and every stop SHALL finish before Desktop closes its diagnostics. A failed step SHALL be recorded as a failed local server stop and SHALL NOT keep Terminay from quitting.

#### Scenario: The terminal service fails to end its sessions
- **WHEN** the person quits choosing to end terminals and the server's terminal service fails to end its sessions
- **THEN** the session holder still ends every shell it keeps
- **AND** Desktop forgets the saved MCP capabilities, stops the MCP endpoint and remote access, and shuts down the local server
- **AND** the desktop diagnostics record the local server stop as failed, not as a clean stop
- **AND** Terminay quits

#### Scenario: Forgetting saved MCP capabilities fails
- **WHEN** the person quits choosing to end terminals and the saved MCP capabilities cannot be removed
- **THEN** Desktop still stops the MCP endpoint and remote access and shuts down the local server
- **AND** the desktop diagnostics record the local server stop as failed

#### Scenario: One stop fails
- **WHEN** stopping the MCP endpoint, remote access, or the local server fails during quit
- **THEN** the other stops still run to completion before Desktop closes its diagnostics
- **AND** the desktop diagnostics record the local server stop as failed

#### Scenario: Every step succeeds
- **WHEN** the person quits choosing to end terminals and every step succeeds
- **THEN** Desktop ends the terminal sessions before it forgets the saved MCP capabilities and shuts down the local server
- **AND** the desktop diagnostics record a clean local server stop

#### Scenario: Terminals are kept
- **WHEN** the person quits keeping terminals running
- **THEN** Desktop neither ends terminal sessions nor forgets the saved MCP capabilities, and still stops the MCP endpoint, remote access and the local server

### Requirement: Settings collections open one level at a time
A Settings collection (Servers, Macros, Workflows, Extensions) SHALL show one level at a time at every width: entering it SHALL show its list, filling the section beside the sidebar. Opening an item SHALL replace the list, titled in the page header with a back link naming the category, which SHALL return to the list. Deleting or forgetting the open item SHALL show the list. A link, command or search result naming an item SHALL open it.

#### Scenario: A wide window shows the list alone
- **WHEN** the user opens Settings › Local › Macros in a 1280px window
- **THEN** the macro list fills the section beside the Settings sidebar and no macro is shown beside it

#### Scenario: Opening an item replaces the list
- **WHEN** the user presses "Update OS" in the macro list
- **THEN** the section shows that macro, the page header is titled "Update OS" with a back link "Macros", and the macro list is not shown

#### Scenario: Back returns to the list
- **WHEN** the user presses the back link "Macros" from an open macro
- **THEN** the macro list is shown again

#### Scenario: Opened at an item
- **WHEN** Settings is opened at the macro "Say hello to person"
- **THEN** that macro is shown, with a back link "Macros"

#### Scenario: Deleting the open item
- **WHEN** the user deletes the open macro
- **THEN** the macro list is shown again

#### Scenario: A phone
- **WHEN** the user opens Macros in a 390px window and presses a macro
- **THEN** the macro replaces the list, with a back link "Macros"

### Requirement: A Settings collection's actions are in the page header
While a Settings collection's list is shown, its add action (Add server…, New macro, New workflow, Install extension…) SHALL be in the page header and SHALL open what it adds in place of the list. While an item is shown, its own controls SHALL be in the page header. Macros and Workflows SHALL show the save status there and SHALL NOT show Save or Discard.

#### Scenario: The add action
- **WHEN** the user opens Settings › Local › Macros
- **THEN** New macro is in the page header and not in the list

#### Scenario: An item's controls
- **WHEN** the user opens a macro
- **THEN** the page header says "Saved" and has no Save or Discard

#### Scenario: Installing an extension
- **WHEN** the user presses Install extension… in the page header of Extensions
- **THEN** the install page opens in place of the list, with a back link "Extensions"

### Requirement: A Settings collection's list keeps unsaved changes and errors in view
Macros and Workflows SHALL show in the page header, both on the list and inside an item, "Saving…" while a change is on its way, "Saved" once it is stored, "Not saved yet" while text that saves on leaving its field is typed, and "Not saved" when a change could not be saved. What could not be saved, and why, SHALL show under the page header at either level, as SHALL a load error.

#### Scenario: Unsaved changes made from the list
- **WHEN** the user clears a macro's name and goes back to the list
- **THEN** the page header says "Not saved", a banner says the macro needs a name, and the macro is marked in the list

#### Scenario: A change made from the list
- **WHEN** the user renames a category in the list
- **THEN** the change is stored and the page header says "Saved"

### Requirement: An empty Settings collection shows one empty state
A Settings collection with nothing to list SHALL show one empty state as the whole section, in a card, with no list and no item beside it, and it SHALL say how to add one with the add action in the page header. A collection that is still loading, or that holds an empty category, SHALL NOT show it, and a filter that matches nothing SHALL NOT show it.

#### Scenario: No saved servers
- **WHEN** the user opens Settings › This device › Servers with no saved servers
- **THEN** the section shows one empty state saying there are no saved servers, with no list column and no detail, and Add server… is in the page header

#### Scenario: Adding from an empty collection
- **WHEN** a server has no workflows and the user presses New workflow in the page header
- **THEN** the new workflow opens in place of the empty state, with a back link "Workflows"

### Requirement: Leaving a server or closing Settings saves first

Choosing another place in Settings, or closing Settings shown inside a project window, SHALL first save macro and workflow edits that are waiting, to the server they were made on. If all are stored it SHALL go on without a question. Otherwise it SHALL ask whether to discard what could not be saved or keep editing.

#### Scenario: Leaving just after typing
- **WHEN** the user types in a macro and chooses another place before it has saved
- **THEN** the edit is stored on the server it was made on and the other place shows, without a question

#### Scenario: Leaving with an edit that cannot be saved
- **WHEN** a macro has no name and the user chooses another place
- **THEN** Settings asks whether to discard it or keep editing, and Keep editing stays on the macro's server

### Requirement: A dropped server stays the one Settings shows
While the server Settings shows is attached but has no connection, Settings SHALL keep showing that server, with its state, and SHALL NOT move to another one. It SHALL NOT send a settings read or change meant for that server to any other server, and SHALL NOT offer to reset it. A server SHALL NOT be written settings that were not read from it. This device's settings SHALL stay editable.

#### Scenario: The shown server drops
- **WHEN** the server shown in Settings loses its connection while another server is connected
- **THEN** Settings still shows the first server, and shows its settings again when it returns, even if the active tab has moved meanwhile

#### Scenario: Nothing reaches another server
- **WHEN** the server shown in Settings has no connection
- **THEN** no reset is offered for it, and no settings read or change is sent to another server

#### Scenario: The active tab moves to a server that is away
- **WHEN** Settings shows a connected server and the active tab moves to one with no connection
- **THEN** Settings stays on the connected server

#### Scenario: A change before the returned server is read
- **WHEN** the server returns and the user changes one of its settings before they have been read
- **THEN** nothing is written to it

#### Scenario: This device while the server is away
- **WHEN** the user changes or resets a setting of this device while that server is out of reach
- **THEN** the change is saved on this device, the page shows it, and nothing is sent to any server

#### Scenario: The server returns
- **WHEN** the dropped server Settings shows is connected again
- **THEN** its reset is offered again and is sent to that server

### Requirement: Every Settings category has its own icon

Each category in the Settings sidebar SHALL have an icon drawn for it. The icon SHALL differ from every other category's and SHALL NOT be an empty circle.

#### Scenario: The Extensions category

- **WHEN** a user opens a server's Settings
- **THEN** **Extensions** has an icon of its own in the sidebar, not an empty circle

#### Scenario: Telling categories apart

- **WHEN** the categories of this device and of a server are compared
- **THEN** no two different categories have the same icon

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

### Requirement: Shortcut recording can be cancelled
In Settings › This device › Shortcuts, a recording row SHALL be highlighted and show a quiet Cancel button in place of Record. During capture it SHALL show instructions in place of the usual detail and hide the binding and More. The row SHALL fill its pane with sizing and instructions based on the primary pointer. Cancel and Escape SHALL end capture, preserve the binding, and focus Record. A valid shortcut SHALL set the binding and end capture.

#### Scenario: Instructions follow the primary pointer
- **WHEN** a person starts recording a shortcut
- **THEN** the detail reads “Press keys on a connected keyboard.” when the primary pointer is touch and “Press a key combination, or Esc to cancel.” otherwise, at any pane width

#### Scenario: Cancel by touch
- **WHEN** a person taps Record and then Cancel on a touch device
- **THEN** the row shows its usual detail, original binding and actions, Record has focus, and normal keyboard input resumes

#### Scenario: Cancel with a mouse
- **WHEN** a person clicks Record and then Cancel
- **THEN** the row shows its usual detail, original binding and actions, Record has focus, and normal keyboard input resumes

#### Scenario: Cancel with Escape
- **WHEN** a person starts recording and presses Escape
- **THEN** the row shows its usual detail, original binding and actions, Record has focus, and normal keyboard input resumes

#### Scenario: Record a replacement
- **WHEN** a person presses a valid shortcut during capture
- **THEN** the row shows the replacement binding with its usual detail and actions, and normal keyboard input resumes

### Requirement: Desktop text field menu

Opening the context menu of an editable text field in a Terminay Desktop window, project, auxiliary or pop-out, SHALL show a native context menu with Undo, Redo, Cut, Copy, Paste and Select all, each disabled while it cannot act, except that Undo and Redo SHALL always be offered in a rich text editor, which keeps its own history. Chosen actions SHALL act on that window's focused field. The native context menu SHALL NOT open where the page draws its own context menu, or on text that is not editable.

#### Scenario: Editing with the menu

- **WHEN** a person right-clicks a text field with no misspelled word under the pointer
- **THEN** the menu shows the edit actions only, and choosing one acts on that field

#### Scenario: Actions that cannot act

- **WHEN** a person right-clicks an empty text field
- **THEN** Undo, Redo, Cut and Copy are disabled

#### Scenario: A password field

- **WHEN** a person right-clicks a password field that has a selection
- **THEN** Cut and Copy are disabled

#### Scenario: A rich text editor

- **WHEN** a person right-clicks in the documentation editor
- **THEN** Undo and Redo are enabled and act on the editor's own history

#### Scenario: The page is replaced

- **WHEN** the page reloads or the window switches server while the menu is open
- **THEN** the menu closes and none of its items act on the new page

#### Scenario: An auxiliary window

- **WHEN** a person right-clicks a text field in the Settings window
- **THEN** the same menu opens

#### Scenario: Opened from the keyboard

- **WHEN** a person opens a text field's context menu with the keyboard
- **THEN** it opens at the field, inside the window, and not at the pointer

#### Scenario: The page draws its own menu

- **WHEN** a person right-clicks a terminal
- **THEN** only the terminal's own context menu opens

#### Scenario: Text that is not editable

- **WHEN** a person right-clicks text outside a text field
- **THEN** no native context menu opens

### Requirement: Desktop spelling corrections

On a word the spell checker marks as misspelled, the Desktop text field menu SHALL start with the spell checker's suggestions, or a disabled "No suggestions" when there are none, followed by Add to dictionary. Choosing a suggestion SHALL replace that word and leave the rest of the text unchanged. Add to dictionary SHALL stop the word being marked in that window and SHALL be remembered. Desktop SHALL NOT give the page the suggestions or a way to change the dictionary.

#### Scenario: Correcting a misspelled word

- **WHEN** a person right-clicks an underlined word in a text field, such as the message box of a bot's chat, and chooses a suggestion
- **THEN** the suggestion replaces the word and the rest of the text is unchanged

#### Scenario: No suggestions

- **WHEN** a person right-clicks an underlined word the spell checker has no suggestion for
- **THEN** the menu starts with a disabled "No suggestions" and still offers Add to dictionary and the edit actions

#### Scenario: Adding a word to the dictionary

- **WHEN** a person right-clicks an underlined word and chooses Add to dictionary
- **THEN** the word is no longer marked, and right-clicking it shows only the edit actions

#### Scenario: A field that is not spell checked

- **WHEN** a person right-clicks a word in a field that turns spell checking off
- **THEN** the menu shows the edit actions only
