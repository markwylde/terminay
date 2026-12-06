## ADDED Requirements

### Requirement: Collection parts are shared

The design system SHALL provide the parts collection pages are built from, each with a kitchen sink entry:

- a **view switch** of pressed-or-not buttons, each with a word and an icon;
- a **collection bar**: a card holding the search with an optional view switch at its end, then a filter row of quick filters and menus;
- a **display panel**: a button named Display that opens a panel joined to it;
- a **group heading**;
- a **card grid**;
- a **collection card**;
- a count beside a page header's title.

A filter row with nothing in it SHALL NOT be drawn.

#### Scenario: View switch states
- **WHEN** the kitchen sink shows a view switch offering Grid and List with List shown
- **THEN** List is pressed, Grid is not, and each button has a word and an icon

#### Scenario: Collection bar on the edge
- **WHEN** a collection bar is drawn in a pane 960 pixels wide
- **THEN** the search icon starts on the 24 pixel edge, the search text starts on the label line 28 pixels later, and the first quick filter's text starts on the 24 pixel edge

#### Scenario: No empty filter row
- **WHEN** a collection bar has no quick filters and no menus
- **THEN** it draws only the search line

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

#### Scenario: A view switch
- **WHEN** a view switch labelled View offers Grid and List and Grid is shown
- **THEN** assistive technology reads a View group with Grid pressed and List not pressed

#### Scenario: A chosen menu item
- **WHEN** a menu offering Chat and Configure opens while Chat is shown
- **THEN** Chat is checked, ends in a tick, and has focus
