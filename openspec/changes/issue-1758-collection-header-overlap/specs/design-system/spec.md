## MODIFIED Requirements

### Requirement: Collection parts are shared

The design system SHALL provide the parts collection pages are built from, each with a kitchen sink entry:

- a **search toggle**: the bare Search button for a page header, opened also by `/`;
- a **filter panel**: a button named Filter, saying how many choices are on, that opens a panel joined to it of named groups of counted choices;
- a **display panel**: a button named Display that opens a panel joined to it, Layout first;
- a **view switch** of pressed-or-not buttons, each with a word and an icon, for Layout;
- a **collection bar**: a card under the header holding the open search and a removable chip for each filter that is on;
- a **collection count** for a page header: how many, then what needs the user as an alert button;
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

## ADDED Requirements

### Requirement: Collection header alerts have an independent target

A collection header alert SHALL have a distinct button with a target of at least 44 by 44 pixels with touch and 32 by 32 pixels with a mouse. Its text SHALL meet 4.5:1 contrast in light and dark. The title, count and alert SHALL have room before the actions.

#### Scenario: A phone shows the Bots header

- **WHEN** the Bots collection example is shown at 320 or 390 pixels with touch
- **THEN** Bots, the count and the alert are legible on the same row as New bot and More
- **AND** a tap at the center of the alert activates it once and adds a Needs you chip while Filter stays closed

#### Scenario: The alert works with a keyboard

- **WHEN** the alert has keyboard focus in the Bots collection example
- **THEN** Enter or Space activates it and adds the Needs you chip

#### Scenario: A wide touch header with filtering active

- **WHEN** the Bots header is 600 pixels wide with touch and a filter active
- **THEN** its alert retains a 44 by 44 pixel target and the title, count and wide-page actions fit with the active Filter badge

### Requirement: The Bots collection example adapts its header actions

Below 600 pixels of page width the Bots collection example SHALL show icon buttons named New bot and More. More SHALL list Search, Filter and Display in the shared popup. Choosing Filter or Display SHALL replace the list with its controls. Search SHALL open and focus the collection search and remain available with the slash shortcut. From 600 pixels the header SHALL show Search, Filter, Display and labeled New bot directly.

#### Scenario: Commands in one phone sheet

- **WHEN** a reader opens More by touch or keyboard in the Bots collection example on a phone
- **THEN** the titled sheet has Close and lists Search, Filter and Display
- **AND** selecting Filter or Display replaces the sheet content with the chosen controls without stacking another sheet
- **AND** Escape dismisses the sheet and returns keyboard focus to More

#### Scenario: Search opens from the sheet

- **WHEN** a reader selects Search from More
- **THEN** the sheet closes and the collection search field receives focus
- **AND** Close search clears the query and returns focus to More

#### Scenario: More in a narrow desktop pane

- **WHEN** a reader opens More in a narrow Bots pane inside a window at least 600 pixels wide
- **THEN** the popup joins the More button

#### Scenario: A wide Bots header

- **WHEN** the Bots collection example is shown on a wide page with a mouse
- **THEN** Search, Filter, Display and labeled New bot are directly available
- **AND** the alert beside the title and count has a target of at least 32 by 32 pixels
