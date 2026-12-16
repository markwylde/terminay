## ADDED Requirements

### Requirement: Collection parts are shared

The design system SHALL provide the parts collection pages are built from, each with a kitchen sink entry:

- a **search toggle**: the bare Search button for a page header, opened also by `/`;
- a **filter panel**: a button named Filter, saying how many choices are on, that opens a panel joined to it of named groups of counted choices;
- a **display panel**: a button named Display that opens a panel joined to it, Layout first;
- a **view switch** of pressed-or-not buttons, each with a word and an icon, for Layout;
- a **collection bar**: a card under the header holding the open search and a removable chip for each filter that is on;
- a **collection count** for a page header: how many, then what needs the user as a link;
- a **group heading**;
- a **card grid**;
- a **collection card**.

A collection bar with no open search and no filter on SHALL NOT be drawn.

#### Scenario: View switch states
- **WHEN** the kitchen sink shows a view switch offering Grid and List with List shown
- **THEN** List is pressed, Grid is not, and each button has a word and an icon

#### Scenario: Collection bar on the edge
- **WHEN** a collection bar with its search open and one chip is drawn in a pane 960 pixels wide
- **THEN** the search icon and the first chip start on the 24 pixel edge, and the search text starts on the label line 28 pixels later

#### Scenario: Nothing to show
- **WHEN** a collection bar has no open search and no chips
- **THEN** nothing is drawn

#### Scenario: Filter says how many are on
- **WHEN** two choices are on in a filter panel
- **THEN** its button reads Filter, then 2

### Requirement: The card grid never scrolls sideways

The card grid SHALL fill its pane's width with cards of at least 280 pixels. When the pane is narrower than that, it SHALL show one card as wide as the pane. It SHALL never make the page scroll sideways.

#### Scenario: A 320 pixel window
- **WHEN** a card grid is drawn on a 320 pixel wide window
- **THEN** each card is as wide as the pane and nothing scrolls sideways

### Requirement: A collection card keeps its own controls apart

A collection card SHALL show its mark, title, detail lines and status in words, and MAY end in controls of its own. When the card has a press, pressing its title SHALL activate it. Pressing one of its own controls SHALL NOT activate the card.

#### Scenario: A switch on a card
- **WHEN** a user turns off a card's own switch
- **THEN** the switch changes and the card's press does not happen

## MODIFIED Requirements

### Requirement: Places show counts and views show which is chosen

A tab SHALL be able to show how many things its place holds, after its name. A button that switches between a few views of the same thing SHALL say which view is shown, to sight and to assistive technology. A view switch SHALL be one group of such buttons, labelled with what it arranges. A menu SHALL be able to mark one item of a set as the chosen one, with a tick and its checked state, and SHALL start focus on that item.

#### Scenario: A counted tab
- **WHEN** a place holding 12 things is shown as a tab
- **THEN** the tab reads its name, then 12

#### Scenario: Two views
- **WHEN** Chat and Configure are two views and Configure is shown
- **THEN** the Configure button is pressed and the Chat button is not

#### Scenario: A chosen menu item
- **WHEN** a menu offering Chat and Configure opens while Chat is shown
- **THEN** Chat is checked, ends in a tick, and has focus

#### Scenario: A view switch
- **WHEN** a view switch labelled View offers Grid and List and Grid is shown
- **THEN** assistive technology reads a View group with Grid pressed and List not pressed
