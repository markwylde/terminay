## MODIFIED Requirements

### Requirement: Unified compact switcher

A compact workspace SHALL provide one switcher, presented as a drawer, that reaches every terminal, file, and folder panel of every project the window presents, on every attached connection. A project the window does not present, such as one in another workspace window, and the automation terminal space SHALL NOT appear in the switcher: not in its rail, its panel, its filter results, or its list of terminals that need the user. Their terminals are reached from the Tabs section. The drawer SHALL hold a project rail along its leading edge and a panel beside it that presents the rail item that is selected. When the drawer opens, the rail item selected SHALL be Home while Home is the selected view and the project in front otherwise. Selecting a project in the rail SHALL present that project in the panel without activating it; only choosing a panel, a folder, or a create action SHALL change what is on screen. The switcher SHALL offer a new terminal in every folder it lists, a new terminal for a presented project whose folders it does not list, a new terminal where the user already is, New project, and Add connection, so every create action absorbed from the collapsed chrome remains reachable. The new terminal where the user already is SHALL be absent when no project is in front rather than acting on an arbitrary one. The switcher SHALL open from the title block and from the connection control, presenting the same content from both.

#### Scenario: Grouped by connection and project
- **WHEN** the switcher opens with two attached connections holding projects with terminals
- **THEN** the rail lists each connection's projects under that connection's name, and selecting a project presents its terminals in the panel

#### Scenario: Opening on the project in front
- **WHEN** a user opens the switcher while project Infra is in front
- **THEN** Infra is selected in the rail and its folder tree fills the panel

#### Scenario: Browsing another project
- **WHEN** a user selects project Docs in the rail while Infra is in front
- **THEN** the panel presents Docs, Infra stays in front, and the terminal on screen is unchanged

#### Scenario: Activating a terminal in a background project
- **WHEN** a user presses a terminal row belonging to a project that is not active
- **THEN** that project becomes active on its own server, that terminal becomes the active terminal, and the switcher dismisses

#### Scenario: Connection control opens the same switcher
- **WHEN** a user presses the connection control on a compact workspace
- **THEN** the switcher opens with the same content the title block opens

#### Scenario: Create actions survive the collapse
- **WHEN** the switcher is open with a project in front
- **THEN** it offers a new terminal on each listed folder, a new terminal where the user already is, New project, and Add connection

#### Scenario: A project whose folders are not listed
- **WHEN** the panel presents a project without listing its folders
- **THEN** its create bar offers a new terminal for that project

#### Scenario: No project in front
- **WHEN** the switcher is open while Home is selected
- **THEN** the new terminal for where the user already is is absent, and the other create actions remain

#### Scenario: Single connection still names its server
- **WHEN** exactly one connection is attached
- **THEN** the rail's server control names that server

#### Scenario: A kept automation terminal is not a project
- **WHEN** the automation terminal space holds a terminal and the switcher opens
- **THEN** no Automations project is in the rail, and filtering for that terminal's title lists nothing from the automation space

#### Scenario: A project of another workspace window
- **WHEN** a project with a terminal is in a workspace view this window does not present and the switcher opens
- **THEN** that project is not in the rail, and the Tabs section lists it

### Requirement: Compact switcher project rail

The switcher's rail SHALL present, from top to bottom: a server control, the Home item, a divider, every project the window presents on every attached connection, and a New project control. Projects SHALL be grouped by connection: the window's current server first, then each other attached connection in the order the server menu lists them. Within a group, projects SHALL appear in the order they hold in the window's project composition. When more than one connection is attached, each group SHALL be headed by that connection's short name. Each project item SHALL show the project's colour, a short form of its name on its tile, and the project's name as a visible label beneath the tile, truncated to the rail's width. It SHALL carry an accessible name made of the project's name followed by the accessible text of its status summary when it has one, and SHALL carry the badge the activity presentation requirement defines, drawn clear of the selection mark. Only the selected item SHALL be marked as selected. Outside edit mode a swipe that starts on a rail item SHALL scroll the rail. The rail SHALL scroll when its items do not fit.

#### Scenario: Rail order
- **WHEN** the switcher opens with one connection holding projects terminay, paged, and dotfiles in that order
- **THEN** the rail shows the server control, Home, a divider, terminay, paged, dotfiles, and New project

#### Scenario: Two connections
- **WHEN** two connections are attached
- **THEN** the current server's projects come first under its short name, and the other connection's projects follow under its own

#### Scenario: Project label and status
- **WHEN** project terminay has one working terminal
- **THEN** its rail item shows terminay beneath its tile, and its accessible name states terminay and 1 working

#### Scenario: One selected item
- **WHEN** the switcher opens with project terminay in front
- **THEN** terminay is marked selected and Home is drawn unselected

### Requirement: Compact switcher Home panel

When the Home item is selected in the rail, the panel SHALL present a header naming Home, a search control, the Home sidebar sections in the Home sidebar's order each with a one-line summary, and beneath them the terminals that need the user across every project the window presents. The section that owns the Home tab in front SHALL be marked current while Home is the selected view. Choosing a section SHALL select Home, open that section as the Home sidebar does, and dismiss the switcher. Pressing a listed terminal SHALL activate it as a panel row does. The Home panel SHALL offer no edit control and no folder tree.

#### Scenario: Opening Workflows from the drawer
- **WHEN** a user selects Home in the rail and chooses Workflows
- **THEN** Home is selected, the Workflows section is the Home tab in front, and the switcher dismisses

#### Scenario: Needs you
- **WHEN** one terminal in another project is waiting for the user and Home is selected in the rail
- **THEN** that terminal is listed under the sections with its project and folder, and pressing it shows it on screen
