## MODIFIED Requirements

### Requirement: Tab identity, styling, and actions

A tab SHALL be renameable and styleable with colour, emoji, terminal-theme controls, and an optional note. Double-clicking the tab or long-pressing it SHALL open that editor. The editor SHALL stay reachable at a width where no tab strip is drawn: a long press on the active terminal's row in the compact switcher SHALL open it, and the **Edit active tab** command SHALL open it for the terminal in front. Tab context actions SHALL expose terminal-specific actions such as recording and moving the tab to another project.

#### Scenario: Opening the tab editor

- **WHEN** the user double-clicks or long-presses a terminal tab
- **THEN** the editor opens with rename, colour, emoji, terminal-theme controls, and an optional note

#### Scenario: Opening the tab editor where no tab strip is drawn

- **WHEN** a user long-presses a terminal row in the compact switcher
- **THEN** that terminal's editor opens with the same controls, and the terminal is not merely activated

#### Scenario: Opening the tab editor by command

- **WHEN** a user invokes **Edit active tab** with a terminal in front
- **THEN** that terminal's editor opens

#### Scenario: Tab context menu

- **WHEN** the user opens a terminal tab's context actions
- **THEN** terminal-specific actions such as recording and moving to another project are available

### Requirement: Touch text selection by hold

A touch held stationary over the xterm surface for one second SHALL enter text selection for the remainder of that gesture: the word under the touch SHALL be selected, subsequent movement SHALL extend the selection, and xterm's panning SHALL be suppressed until the touch is released. A touch that travels beyond the movement threshold before the hold elapses SHALL remain a pan and SHALL NOT be translated or suppressed. A gesture that entered text selection SHALL NOT focus the terminal on release and SHALL NOT cause a software keyboard to be presented. A selection made this way SHALL offer a copy affordance, since a touch device cannot reach the terminal context menu.

Hold-to-select SHALL be governed by an **Edit > Enable text selection** toggle that is enabled by default and remembered per device. The preference SHALL NOT travel between devices or reach host settings. While it is disabled, a hold SHALL behave exactly as a touch that never held.

#### Scenario: Holding to select

- **WHEN** a user touches the xterm surface and holds it stationary for one second
- **THEN** the word under the touch is selected
- **AND** movement that follows extends the selection instead of panning the terminal

#### Scenario: Releasing a touch selection

- **WHEN** the user lifts the finger that made a touch selection
- **THEN** the selection remains and a copy affordance is offered for it
- **AND** the terminal is not focused and no software keyboard is presented

#### Scenario: A pan is never a selection

- **WHEN** a touch travels beyond the movement threshold before the hold elapses
- **THEN** no selection is made and xterm handles the gesture as it handles any other touch pan

#### Scenario: Holding in a mouse tracking program

- **WHEN** a user holds stationary for one second while the foreground program is in mouse tracking mode
- **THEN** the hold selects text for the length of that gesture
- **AND** the program's own drag handling is restored when the touch is released

#### Scenario: Text selection disabled

- **WHEN** Enable text selection is off and a user holds stationary over the terminal
- **THEN** no selection is made and the touch behaves exactly as it would without the feature

#### Scenario: The preference is per device

- **WHEN** a device changes Enable text selection
- **THEN** the choice is remembered for that device only and no other device attached to the workspace is affected

### Requirement: Terminal zoom scope

Desktop Zoom in, Zoom out, and Reset zoom SHALL change one app-wide content zoom level and SHALL publish it as a `terminal.zoom` host event. That level SHALL change workspace terminal font size, Documentation editor text size, and bot chat text size. They SHALL NOT zoom the surrounding UI.

#### Scenario: Zoom invoked

- **WHEN** the user invokes Desktop Zoom in, Zoom out, or Reset zoom
- **THEN** the terminal font size, Documentation text size, and bot chat text size change and a `terminal.zoom` host event is published
- **AND** the surrounding UI is not zoomed

### Requirement: Renderer reload restores interactive control

Reloading a renderer, including a cache-ignoring Force reload, SHALL hydrate each still-running session from its checkpoint and SHALL make the restored surface the interactive presentation owner. Input and live output SHALL resume immediately, and a stale attachment from the discarded document SHALL NOT leave the tab looking live while silently discarding keystrokes.

#### Scenario: Force Reload

- **WHEN** a renderer is reloaded, including a cache-ignoring Force reload
- **THEN** each still-running session hydrates from its checkpoint and the restored surface becomes the interactive presentation owner
- **AND** input and live output resume immediately without a stale attachment silently discarding keystrokes

### Requirement: Tab dialogs and tool windows are cards of shared parts

Edit project tab, Edit terminal tab and Install Terminay MCP SHALL be named cards of shared fields, choices, switches and rows, with one primary button first. The Performance log SHALL be a page of named cards that keeps its tables.

#### Scenario: Editing a terminal tab
- **WHEN** a user opens Edit terminal tab
- **THEN** Name, Icon, the hue and Track activity are rows of one card, Track activity is a switch, and Save comes before Cancel
