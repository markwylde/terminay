# collection-pages Specification

## Purpose

TBD - created by archiving change collection-pages-share-one-frame. Update Purpose after archive.

## Requirements

### Requirement: Collection pages share one frame

Home's Tabs, Bots, Workflows, Pull requests and Issues sections SHALL be collection pages. While a collection page's pane is wider than 600 pixels, it SHALL present, top to bottom:

- a **header** holding the title, a count of what it shows when it has one, and then the page's controls: a bare Search button, Filter when the page can be narrowed, Display when its items can be drawn in more than one way, and the page's other actions;
- a **collection bar**, drawn only while search is open or a filter is on;
- the page's items.

Each part SHALL use the same shared component and sit in the same place on every collection page. Nothing SHALL stand between the header and the items while search is closed and no filter is on.

#### Scenario: Same place on every page
- **WHEN** a user opens Workflows and then Pull requests on a wide window
- **THEN** both show Search, Filter and Display in the header, in that order, and their items directly under it

#### Scenario: A phone keeps its page
- **WHEN** a phone opens Home › Bots
- **THEN** the compact Bots page is shown, with no collection bar until search is opened or a filter is on

### Requirement: Header actions in one order

A collection page's header SHALL end with its actions in this order: Search, Filter, Display, an "Updated" time, Refresh, then at most one primary action. A Reset view SHALL end the Display panel, not the header.

#### Scenario: Updated, Refresh and nothing else
- **WHEN** the Pull requests page has loaded
- **THEN** its header ends with Search, Filter, Display, the Updated time and then Refresh

#### Scenario: A primary action
- **WHEN** the Bots page is shown
- **THEN** its header ends with New bot as its one primary action

### Requirement: Search opens on demand

A collection page's search SHALL be behind a bare Search button in its header. Pressing it, or pressing `/` while focus is in neither a field nor a terminal, SHALL open the collection bar's search field and focus it. The field SHALL stay shown while it holds text. Closing the search SHALL clear its text. Escape in an empty field SHALL close it.

#### Scenario: Opening search
- **WHEN** a user presses Search on the Bots page
- **THEN** a search field appears under the header with focus in it

#### Scenario: Slash inside a terminal
- **WHEN** a user types `/` in a terminal
- **THEN** the terminal receives it and no search opens

#### Scenario: Closing clears
- **WHEN** a user who has typed "wren" presses Search again
- **THEN** the field closes and every bot is shown

### Requirement: Filter narrows, and shows what it narrowed

Everything that narrows a collection page's items SHALL be in its **Filter** panel, joined to its button: each group, such as Status, Project or State, under its name, each choice with how many items it would show when the page knows. Choices are on or off, and any number may be on; a group with none on keeps every item. A group whose source can be asked for only one choice at a time SHALL replace the choice that is on when another is pressed. The panel SHALL stay open while choices change. The Filter button SHALL say how many choices are on. Each choice that is on SHALL be a removable chip in the collection bar, and two or more SHALL be offered Clear.

#### Scenario: Counted choice
- **WHEN** the Bots page shows five stopped bots and a user opens Filter
- **THEN** the Stopped choice reads Stopped, then 5

#### Scenario: A chip per filter
- **WHEN** a user turns on Needs you and Working on Workflows
- **THEN** the Filter button reads 2, the collection bar shows a Needs you chip, a Working chip and Clear, and removing the Working chip leaves only Needs you on

#### Scenario: No filter, no bar
- **WHEN** no filter is on and search is closed
- **THEN** no collection bar is drawn

### Requirement: The header names what needs the user

When some of a collection page's items need the user, its header count SHALL be followed by how many, as an alert button, such as "1 needs you". Pressing it SHALL show only those items through the Filter, as a chip. A count of none SHALL never be shown, and status counts SHALL NOT stand in the header otherwise.

#### Scenario: One workflow needs the user
- **WHEN** one of three workflows is waiting on the user
- **THEN** the Workflows header reads 3 · 1 needs you, and pressing "1 needs you" shows that workflow alone with a Needs you chip

#### Scenario: Nothing waiting
- **WHEN** no bot is waiting on the user
- **THEN** the Bots header shows only its count

### Requirement: Display holds how items are drawn

When a page's items can be drawn in more than one way, a **Display** button SHALL open a panel joined to it holding, in order: Layout, the page's views; then its Group and Sort choices; then the options that change what each item shows, on-or-off options as switches; then Reset view, when the page has one and an option differs from its default. Display SHALL never hide an item. The panel SHALL stay open while its options change. Escape, or a press outside it, SHALL close it and return focus to its button.

#### Scenario: Workflows Display panel
- **WHEN** a user opens Display on the wide Workflows page
- **THEN** a panel joined to the button offers Layout (Stack, Columns, List), then Group and Sort, then Groups, Notes, Show finished and Narrow columns

#### Scenario: Changing two options
- **WHEN** a user picks Columns in the Display panel
- **THEN** the panel stays open and Narrow columns can be changed next

### Requirement: One view vocabulary

Collection pages SHALL name their views from one set:

- **List**: rows under column headings;
- **Grid**: cards in a grid;
- **Stack**: long cards, one above another;
- **Columns**: tall cards side by side;
- **Board**: status columns;
- **Projects**: one card per project, on Tabs only.

A page SHALL offer only the views that suit its items and SHALL open in its default until the user chooses another. Every view of a page SHALL show the same items under the active search and filters. Display's Layout SHALL name each view with a word and an icon and SHALL mark the shown view as pressed. A page with one view SHALL show no Layout.

#### Scenario: Switching view keeps the items
- **WHEN** a user filters Bots to Stopped and switches from Grid to List
- **THEN** List shows exactly the stopped bots that Grid showed

#### Scenario: The shown view is pressed
- **WHEN** Workflows shows its Stack view
- **THEN** Stack is pressed in Display's Layout and Columns and List are not

### Requirement: The chosen view is remembered per page on the device

The view a user chooses on a collection page SHALL be per-device presentation state for that page alone. It SHALL be restored when the page is next shown, including after the client reloads. It SHALL NEVER be written to server-owned workspace state. When the remembered view cannot be read, names a view the page does not offer, or device storage is unavailable, the page SHALL open in its default view and report no error.

#### Scenario: Remembered after reload
- **WHEN** a user switches Pull requests to Grid and the client reloads
- **THEN** Pull requests opens in Grid and Issues still opens in List

#### Scenario: Unknown remembered view
- **WHEN** the stored view for Bots names a view Bots does not offer
- **THEN** Bots opens in Grid and no error is reported

#### Scenario: Two devices
- **WHEN** one device switches Bots to List
- **THEN** another device's Bots page stays in its own view

### Requirement: Folding groups share one heading

On a collection page whose groups fold, each group SHALL be headed by one shared heading, a heading to assistive technology. Its fold control, which reports whether the group is expanded, holds, in order:

- the group's swatch;
- its kind, when it has one;
- its name;
- how many items it holds.

Any summary the page adds SHALL follow the fold control.

#### Scenario: Folding a group
- **WHEN** a user presses the fold control of the markwylde/terminay group on Issues
- **THEN** the group's items are hidden and the control reports the group collapsed

#### Scenario: Unfolding it
- **WHEN** the user presses it again
- **THEN** the group's items are shown and the control reports the group expanded
