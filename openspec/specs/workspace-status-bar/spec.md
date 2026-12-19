# workspace-status-bar Specification

## Purpose
The workspace status bar is the quiet strip along the bottom of a workspace window. It tells the user, at a glance, where the focused terminal is — its split, title, working directory and branch — and whether other devices are connected to the active server.

## Requirements

### Requirement: Workspace status bar placement and appearance

A workspace window SHALL show one status bar along its bottom edge, below the workspace content and spanning the full window width, whenever the status bar visibility preference for the current layout is on. It SHALL be tinted with the active tab's project colour, the same colour that runs through the joined chrome band, and SHALL follow that colour when the active project tab changes. On the Home dashboard it SHALL use the Home chrome colour.

#### Scenario: Status bar follows the project colour

- **WHEN** the user switches from one project tab to another project tab with a different colour
- **THEN** the status bar takes the newly active project's colour

#### Scenario: Compact chrome

- **WHEN** the workspace renders in the compact chrome layout on a device with no saved compact preference
- **THEN** no status bar is shown

### Requirement: Focused terminal summary

When a terminal holds focus in the active project, the left side of the status bar SHALL describe that terminal. It SHALL show, in order: a tab segment holding a miniature of the project's split layout, with the group that holds the focused terminal highlighted, followed by the focused terminal's title; the terminal's observed working directory as a breadcrumb of path segments, with the user's home directory shown as `~` and long paths collapsed from the middle so the last segments stay visible; and a branch chip naming the Git branch of the project worktree that contains that directory. The branch chip SHALL show the count of uncommitted changes when there are any and the count of commits ahead of the default branch when there are any. When the directory is not inside a known worktree of the project, the branch chip SHALL be omitted; the status bar SHALL NOT claim the directory is not a repository, because it may be one the project does not track. When the working directory has not been observed, the breadcrumb and branch chip SHALL be omitted rather than showing the spawn directory as though it were current. When the active tab is not a project, or the project has neither a focused terminal nor a focused file panel, the left side SHALL be empty.

#### Scenario: Focused terminal in a repository

- **WHEN** the focused terminal's working directory is inside a project worktree on branch `feat/auto-expose` with three uncommitted changes and two commits ahead of the default branch
- **THEN** the status bar shows the terminal's title, its directory breadcrumb, and a branch chip reading `feat/auto-expose` with the uncommitted and ahead counts

#### Scenario: Directory outside the project's worktrees

- **WHEN** the focused terminal's working directory is not inside a known worktree of the project
- **THEN** the status bar shows the breadcrumb and no branch chip

#### Scenario: Split layout miniature

- **WHEN** the project's layout has two side-by-side groups and the focused terminal is in the right-hand group
- **THEN** the miniature shows two side-by-side cells with the right-hand cell highlighted

#### Scenario: Home dashboard

- **WHEN** the Home dashboard is the active tab
- **THEN** the left side of the status bar is empty

### Requirement: Status bar follows focus

The status bar SHALL update when terminal focus moves between tabs, split groups, or projects, and SHALL refresh the working directory and branch while the same terminal stays focused so that a `cd` or branch switch is reflected without changing focus. When focus moves between terminals whose working directories share leading path segments, only the segments that differ SHALL animate in; the shared segments SHALL stay in place. Animation SHALL be suppressed when the user prefers reduced motion.

#### Scenario: Moving focus between nested directories

- **WHEN** focus moves from a terminal in `~/Projects/terminay/terminay` to a terminal in `~/Projects/terminay/terminay/apps/web`
- **THEN** the shared segments stay in place and only `apps` and `web` animate in

#### Scenario: Directory change in the focused terminal

- **WHEN** the user runs `cd` in the focused terminal
- **THEN** the breadcrumb and branch chip update without the user changing focus

### Requirement: Remote access indicator

The right side of the status bar SHALL show the remote access state of the active tab's server, with a status dot. When the server is the Desktop Local server and it is not exposed, the dot SHALL be an outlined neutral dot; this normal state SHALL NOT use red. When the server is exposed, or is not the Desktop Local server, and there are no active remote connections, the dot SHALL be grey. With no connections, the Desktop Local server's indicator in the bar SHALL show the dot alone with no visible text label, and any other server's SHALL show a short **No devices** label. In the status bar's popup, where there is room, an indicator without a label SHALL show its accessible name as text. When at least one remote connection is active the dot SHALL be blue, the indicator SHALL show one device icon per connection, up to a small fixed maximum, and a count label such as `2 devices`. A server that is not the Desktop Local server SHALL never show the not-exposed state. It SHALL NOT repeat the server name, which the header connections control already shows. Activating the indicator SHALL open the connection menu, and it SHALL carry an accessible name and a tooltip with the same words, which state the exposure state and, while exposed, the connection count.

#### Scenario: Local server not exposed

- **WHEN** the active tab's server is the Desktop Local server and it is not exposed
- **THEN** the dot is an outlined neutral dot, not red, and no device icons or visible text label are shown
- **AND** its tooltip and accessible name read **Remote access, not exposed**

#### Scenario: Exposed with no connections

- **WHEN** the active tab's server is exposed and has no active remote connections
- **THEN** the dot is grey and no device icons are shown
- **AND** its tooltip and accessible name say that it is exposed with no devices connected

#### Scenario: Another server with no connections

- **WHEN** the active tab's server is not the Desktop Local server and has no active remote connections
- **THEN** the dot is grey and the label reads **No devices**

#### Scenario: Devices connected

- **WHEN** two remote devices are connected to the active tab's server
- **THEN** the dot is blue and the indicator shows two device icons and `2 devices`

#### Scenario: Indicator opens the connection menu

- **WHEN** the user activates the remote access indicator
- **THEN** the connection menu opens

### Requirement: Status bar visibility preference

Whether the status bar is shown SHALL be a device-local preference that persists across restarts, held separately for the regular layout and the compact chrome layout. The regular layout preference SHALL default to shown and the compact chrome layout preference SHALL default to hidden. The **Show status bar** command SHALL toggle the preference for the layout currently in effect, and every menu that offers the command with a check mark in a workspace document SHALL show whether the status bar is currently shown in that document. Hiding the status bar SHALL give its height back to the workspace content.

#### Scenario: Default

- **WHEN** a user opens Terminay on a device with no saved preference
- **THEN** the status bar is shown in the regular layout and hidden in the compact chrome layout

#### Scenario: Hidden preference persists

- **WHEN** a user hides the status bar and restarts Terminay
- **THEN** the status bar remains hidden

#### Scenario: Showing the status bar at phone width

- **WHEN** the workspace renders in the compact chrome layout with the status bar hidden and the user chooses **Show status bar**
- **THEN** the status bar is shown and the View menu shows the command as checked

#### Scenario: Menu reflects compact default

- **WHEN** the browser host renders in the compact chrome layout with no saved compact preference
- **THEN** the View menu shows **Show status bar** unchecked

### Requirement: Focused file summary

When a file panel is the active panel of the active project, the left side of the status bar SHALL describe that file instead of a terminal. It SHALL show, in order: a tab segment holding the split layout miniature, with the group that holds the file panel highlighted, followed by the panel's title; the file's folder as a breadcrumb in the same form as a terminal's working directory; a branch chip when that folder is inside a known worktree of the project; the file's size in a short human-readable form, with the exact byte count available on hover; and an unsaved marker while the panel has unsaved changes. The size SHALL be omitted until the server has described the file. The summary SHALL update when the file's size or unsaved state changes and when focus moves to another panel, without polling.

#### Scenario: Focused file

- **WHEN** a 7,844-byte file in a project worktree on branch `main` is the active panel
- **THEN** the status bar shows the file's name, its folder breadcrumb, a branch chip reading `main`, and `7.7 KB`

#### Scenario: Unsaved changes

- **WHEN** the user edits the focused file without saving
- **THEN** the status bar shows the unsaved marker
- **AND** the marker clears when the file is saved

#### Scenario: Focus returns to a terminal

- **WHEN** focus moves from a file panel to a terminal
- **THEN** the status bar describes that terminal

### Requirement: Pixel dock in the status bar

When the active tab's server has Pixel enabled, the right side of the status bar SHALL hold Pixel's dock, placed before the remote access indicator. The dock SHALL show a small static Pixel that fits within the status bar's height without changing it. It SHALL be keyboard-operable and SHALL carry an accessible name and tooltip that say Pixel's state. The dock SHALL follow the active tab's server: switching to a tab on a server with Pixel disabled SHALL remove it. The dock SHALL be present on the Home dashboard as well as on project tabs.

#### Scenario: Dock beside the remote indicator

- **WHEN** the status bar is shown and the active tab's server has Pixel enabled
- **THEN** the right side shows the docked Pixel immediately before the remote access indicator, and the status bar's height is unchanged

#### Scenario: Server without Pixel

- **WHEN** the user switches to a tab whose server has Pixel disabled
- **THEN** the status bar shows no Pixel dock

#### Scenario: Keyboard activation

- **WHEN** the dock has keyboard focus and the user presses Enter
- **THEN** Pixel comes out with its chat balloon open

### Requirement: The status bar is made of items
Everything the status bar shows SHALL be an item: Terminal or file, Server load, Pixel, Devices, Space and Separator. Each item SHALL be in the bar, in the popup, or not used. The bar SHALL draw its items in their arranged order. Space SHALL take the spare width. Separator SHALL draw a line. With nothing saved, the bar SHALL hold Terminal or file, Server load, Pixel and Devices, in that order, and the popup SHALL be empty.

#### Scenario: Nothing saved
- **WHEN** a user opens Terminay on a device with no saved arrangement
- **THEN** the bar shows the focused summary, then Server load when it is turned on, then Pixel, then Devices, and no popup button

#### Scenario: An item moved to the start
- **WHEN** a user moves Devices to the start of the bar
- **THEN** the remote access indicator is the first thing in the bar and still opens the connection menu

#### Scenario: Space and Separator
- **WHEN** a user puts Space and then Separator in the bar after Devices
- **THEN** the line is drawn at the end of the bar, because Space takes the width before it

### Requirement: Other requirements describe the default arrangement
Where another requirement of this capability names a side of the bar or the order of two items, it SHALL describe the default arrangement. An item that is moved SHALL keep its content and behaviour. An item that is not used SHALL NOT be drawn, and Pixel that is not used SHALL have no dock on that device while the bar is shown.

#### Scenario: The focused summary is not used
- **WHEN** a user sets Terminal or file to not used
- **THEN** the bar shows no title, folder or branch, and the other items stay

#### Scenario: Pixel is not used
- **WHEN** a user sets Pixel to not used on a server with Pixel enabled
- **THEN** the bar shows no Pixel dock on that device

### Requirement: The popup opens from the end of the bar
While an item is in the popup, the bar SHALL end in a More button. Pressing it SHALL open the popup joined to the button as one shape, or as a sheet in the compact chrome layout. The popup SHALL list its items in order, each under its name. Escape or a press outside SHALL close it and return focus to the button. With no item in the popup there SHALL be no More button. Space and Pixel SHALL NOT be placed in the popup.

#### Scenario: An item in the popup
- **WHEN** a user moves Terminal or file to the popup and presses the More button
- **THEN** the popup opens from the end of the bar and shows the focused summary under its name

#### Scenario: An empty popup
- **WHEN** no item is in the popup
- **THEN** the bar shows no More button

#### Scenario: Compact chrome
- **WHEN** the More button is pressed in the compact chrome layout
- **THEN** the popup opens as a sheet at the bottom with a title and Close

### Requirement: Items are arranged in Settings
Settings SHALL list the items under Appearance, Status Bar, in three groups: Bar, Popup and Not used. A user SHALL move an item by dragging it to a group or onto another item, and SHALL be able to make every move from the item's menu: a step earlier or later, to the bar, to the popup, or not used. A move SHALL apply to the open workspace at once and save without a Save button. Reset status bar SHALL restore the default arrangement.

#### Scenario: Moving from the menu
- **WHEN** a user opens the menu of Devices and chooses Move left
- **THEN** Devices moves one place earlier in the bar, in Settings and in the workspace

#### Scenario: Dragging to the popup
- **WHEN** a user drags Devices onto the Popup group
- **THEN** Devices leaves the bar and the More button appears

#### Scenario: Reset
- **WHEN** a user presses Reset status bar
- **THEN** every item returns to its default place and order

### Requirement: The arrangement is kept per device
The arrangement SHALL be a device-local preference that persists across reloads and restarts, and SHALL apply to the regular and the compact chrome layout alike. A stored arrangement that names an unknown item, repeats an item, or puts an item where it cannot go SHALL have that entry dropped. A stored value that is not an arrangement SHALL be read as the default.

#### Scenario: Reload
- **WHEN** a user arranges the bar and reloads the workspace
- **THEN** the bar shows the same items in the same places and order

#### Scenario: Another device
- **WHEN** a user arranges the bar on one device and opens the same server on another
- **THEN** the other device keeps its own arrangement

### Requirement: Nothing is measured while it is out of view
Server load SHALL be watched only while it is in view: in a shown bar, or in the popup while the popup is open. Not used, in a closed popup, or with the bar hidden, the device SHALL NOT ask the server to sample its host. The focused terminal's working directory SHALL NOT be fetched while Terminal or file is not drawn.

#### Scenario: Server load in a closed popup
- **WHEN** Server load is in the popup and the popup is closed
- **THEN** the device holds no host stats watch

#### Scenario: The popup opens
- **WHEN** the user opens the popup that holds Server load
- **THEN** the device starts watching and the figures fill in
