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
