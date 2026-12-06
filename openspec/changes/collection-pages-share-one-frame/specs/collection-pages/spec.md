## ADDED Requirements

### Requirement: Collection pages share one frame

Home's Tabs, Bots, Workflows, Pull requests and Issues sections SHALL be collection pages. While a collection page's pane is wider than 600 pixels, it SHALL present, top to bottom:

- a **header**: the title, then a count of what it shows when it has one;
- a **search card**: the page's search field, then the page's **view switch** when the page offers more than one view;
- a **filter row** in that card, holding the page's quick filters and menus;
- the page's items.

Each part SHALL use the same shared component and sit in the same place on every collection page.

#### Scenario: Same place on every page
- **WHEN** a user opens Workflows and then Pull requests on a wide window
- **THEN** both show the title in the header, the search field first in the search card, and the quick filters at the start of the filter row

#### Scenario: A phone keeps its page
- **WHEN** a phone opens Home › Bots
- **THEN** the compact Bots page is shown, with no search card or view switch from the frame

### Requirement: Header actions in one order

A collection page's header SHALL end with its actions in this order: an "Updated" time, then Refresh or Reset view, then at most one primary action.

#### Scenario: Updated, Refresh and nothing else
- **WHEN** the Pull requests page has loaded
- **THEN** its header ends with the Updated time and then Refresh

#### Scenario: A primary action
- **WHEN** the Bots page is shown
- **THEN** its header ends with New bot as its one primary action

### Requirement: Quick filters are filled and counted

A collection page's quick filters SHALL be small filled buttons, never underlined like tabs, and SHALL sit at the start of the filter row. When the page knows how many items a quick filter would show, that number SHALL follow its name. A quick filter that is on SHALL report itself pressed.

#### Scenario: Counted filter
- **WHEN** the Bots page shows five stopped bots
- **THEN** its Stopped filter reads Stopped, then 5

#### Scenario: Chosen filter
- **WHEN** a user turns on Needs my review on Pull requests
- **THEN** that filter reports itself pressed and the others do not

### Requirement: Menus and the Display panel end the filter row

The filter row SHALL end with the page's menus, each a button naming its current value, such as Group, Sort, State, Account or Projects. When the page has options that change how its items are drawn, a **Display** button SHALL come last. Display opens a panel joined to its button, in which on-or-off options are switches and other options are choices. The panel SHALL stay open while its options are changed. Escape, or a press outside the panel, SHALL close it and return focus to its button.

#### Scenario: Workflows Display panel
- **WHEN** a user opens Display on the wide Workflows page
- **THEN** a panel joined to the button offers Layout and Notes as choices and Show finished and Narrow columns as switches

#### Scenario: Changing two options
- **WHEN** a user turns Show finished off in the Display panel
- **THEN** the panel stays open and Narrow columns can be changed next

#### Scenario: A page with nothing to display
- **WHEN** the Bots page is shown
- **THEN** its filter row has no Display button

### Requirement: One view vocabulary

Collection pages SHALL name their views from one set:

- **List**: rows under column headings;
- **Grid**: cards in a grid;
- **Stack**: long cards, one above another;
- **Columns**: tall cards side by side;
- **Board**: status columns;
- **Projects**: one card per project, on Tabs only.

A page SHALL offer only the views that suit its items and SHALL open in its default until the user chooses another. Every view of a page SHALL show the same items under the active search and filters. The view switch SHALL name each view with a word and an icon and SHALL mark the shown view as pressed. A page with one view SHALL show no view switch.

#### Scenario: Switching view keeps the items
- **WHEN** a user filters Bots to Stopped and switches from Grid to List
- **THEN** List shows exactly the stopped bots that Grid showed

#### Scenario: The shown view is pressed
- **WHEN** Workflows shows its Stack view
- **THEN** the Stack button is pressed and Columns and List are not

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
