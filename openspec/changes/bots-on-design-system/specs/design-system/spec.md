## ADDED Requirements

### Requirement: A surface can be held dark
The package SHALL offer a surface that keeps the dark palette whatever the system's colour setting, for a screen that sits in a workspace with no light theme. The menus, sheets and confirmations opened from inside it SHALL be dark too. Parts outside it SHALL keep following the system.

#### Scenario: A light system
- **WHEN** the system colour setting is light and a page is inside a dark surface
- **THEN** the page, its cards, and the menu and confirmation it opens use the dark palette

#### Scenario: Beside the surface
- **WHEN** another page in the same window is outside the dark surface on a light system
- **THEN** it uses the light palette

### Requirement: Places show counts and views show which is chosen
A tab SHALL be able to show how many things its place holds, after its name. A button that switches between a few views of the same thing SHALL say which view is shown, to sight and to assistive technology. A menu SHALL be able to mark one item of a set as the chosen one, with a tick and its checked state, and SHALL start focus on that item.

#### Scenario: A counted tab
- **WHEN** a place holding 12 things is shown as a tab
- **THEN** the tab reads its name, then 12

#### Scenario: Two views
- **WHEN** Chat and Configure are two views and Configure is shown
- **THEN** the Configure button is pressed and the Chat button is not

#### Scenario: A chosen menu item
- **WHEN** a menu offering Chat and Configure opens while Chat is shown
- **THEN** Chat is checked, ends in a tick, and has focus

### Requirement: A long text area in a card is under its label
A field of several lines in a card SHALL sit under its label at the card's full width, at every width, whether or not it has help. In a narrow pane a one-line field with no help SHALL also sit under its label.

#### Scenario: Instructions with no help
- **WHEN** a card holds a field of several lines that has no help
- **THEN** its label is above the text area and the text area is as wide as the card
