## MODIFIED Requirements

### Requirement: Open window placement

An open window SHALL float above its terminal's pane without changing the terminal's size. On a pane at least 560 CSS pixels wide it SHALL, until the user moves or resizes it, be 440 pixels wide, sit at the bottom-left of the pane, and take the height of its content, capped at 60% of the pane's height; taller content SHALL scroll inside the window. On a narrower pane it SHALL be a sheet spanning the pane's width at the bottom edge, under the same height cap. A window SHALL have a title bar showing its title and its source, with controls to minimise it, make it fill the pane, and close it. A window's surface SHALL be opaque whatever the terminal's theme background is, so that nothing behind it shows through. Where the pane shows rows of its own under the terminal, such as the software keyboard's accessory row, a window SHALL end above them, including while it fills the pane. On a touch device, the window's title-bar controls SHALL NOT move the keyboard focus, so that using them neither raises nor dismisses the software keyboard.

#### Scenario: Short content on a desktop pane

- **WHEN** a window whose content is 240 pixels tall opens in a pane 700 pixels tall and 1250 pixels wide
- **THEN** it appears at the bottom-left, 440 pixels wide, sized to its content, and the terminal keeps its rows and columns

#### Scenario: Tall content

- **WHEN** a window's content is taller than 60% of the pane
- **THEN** the window is 60% of the pane's height and its content scrolls inside it

#### Scenario: Phone-width pane

- **WHEN** a window opens in a pane 390 pixels wide
- **THEN** it is a sheet spanning the pane's width at the bottom edge with touch-sized title-bar controls

#### Scenario: Sheet while the keyboard accessory row is shown

- **WHEN** a window is open as a sheet on a phone and the terminal's keyboard accessory row is shown
- **THEN** the sheet's bottom edge is the accessory row's top edge and the row stays fully usable

#### Scenario: Translucent terminal theme

- **WHEN** a window opens over a terminal whose theme background is translucent
- **THEN** no terminal output is visible through the window's title bar or body

#### Scenario: Fill the pane

- **WHEN** the user chooses the fill control on an open window
- **THEN** the window covers the whole pane until the user restores or minimises it

### Requirement: Minimised windows are edge tabs in a rail

A minimised window SHALL appear as a tab attached to the bottom edge of its terminal's pane, showing the window's title and a control that closes the window without opening it. While a terminal has at least one minimised window, the pane SHALL reserve a rail along its bottom edge that holds the tabs, and the terminal viewport SHALL end above the rail so that no terminal output, cursor, or input surface is covered. While a terminal has no minimised window there SHALL be no rail and the terminal SHALL fill the pane. Tabs SHALL line up from the left in creation order. A tab SHALL be draggable along the bottom edge only, and its position SHALL be a preference of the client that moved it. Activating a tab SHALL restore its window. An open window SHALL sit above the rail. Where the pane shows rows of its own under the terminal, such as the software keyboard's accessory row, the rail and its tabs SHALL sit directly above those rows and SHALL NOT cover them. A tab's surface SHALL be opaque. A tab SHALL be as wide as its title while the tabs fit along the edge. When they do not, they SHALL share the edge, the widest giving way first, so that no tab covers another the user has not dragged.

#### Scenario: Minimising the only window

- **WHEN** the user minimises a terminal's only window
- **THEN** a tab with the window's title appears at the bottom-left, the rail appears, and the terminal ends above the rail

#### Scenario: Minimised window while the keyboard accessory row is shown

- **WHEN** a terminal on a phone has a minimised window and its keyboard accessory row is shown
- **THEN** the tab sits in the rail directly above the accessory row and covers none of its keys

#### Scenario: Closing a window from its tab

- **WHEN** the user activates the close control on a minimised window's tab
- **THEN** the window ends without opening, and its tab is removed

#### Scenario: Restoring the only minimised window

- **WHEN** the user activates the only tab
- **THEN** the window opens, the rail disappears, and the terminal fills the pane

#### Scenario: Dragging a tab

- **WHEN** the user drags a tab
- **THEN** it moves left and right along the bottom edge and does not leave the edge

#### Scenario: Terminal without windows

- **WHEN** a terminal has no windows
- **THEN** its pane has no rail and no tab

#### Scenario: Two long titles on a phone

- **WHEN** a terminal in a pane 390 pixels wide has two minimised windows whose titles are each longer than the pane
- **THEN** both tabs are inside the pane, side by side, with their titles cut and their close controls in view
