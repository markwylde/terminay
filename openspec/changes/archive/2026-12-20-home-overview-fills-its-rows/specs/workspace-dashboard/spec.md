## MODIFIED Requirements

### Requirement: Customising the Home overview

The Home overview SHALL offer an edit mode in which the user can hide any widget, show a hidden widget again, reorder widgets by dragging them or with move-earlier and move-later controls, choose each widget's size from the sizes that widget allows, and reset the overview to its default layout. Quick actions SHALL allow small and wide; every other widget SHALL allow small, wide, and tall. While in edit mode, activating a widget SHALL NOT navigate. Each change SHALL take effect immediately.

#### Scenario: Hiding a widget

- **WHEN** a user enters edit mode and hides the Connections widget
- **THEN** Connections leaves the grid and appears in the list of hidden widgets, from which it can be added back

#### Scenario: Reordering by keyboard

- **WHEN** a user in edit mode focuses the Bots widget and activates Move earlier
- **THEN** Bots swaps places with the widget shown before it

#### Scenario: Resizing

- **WHEN** a user in edit mode sets the Workflows widget to wide and the grid has two columns or more
- **THEN** it spans at least two of them

#### Scenario: Resetting

- **WHEN** a user in edit mode activates Reset
- **THEN** every widget returns to its default visibility, order, and size

### Requirement: Home overview grid order

Widgets SHALL be placed in the stored order, left to right and top to bottom, and the visual order SHALL equal the stored order and the keyboard focus order; a later widget SHALL NOT be moved ahead of an earlier one to fill a gap. The grid SHALL have no empty cell: a widget SHALL be drawn larger than its size where cells would otherwise be left over, in edit mode too, and its stored size SHALL NOT change. When the overview is narrow enough to fit only one column, a wide widget SHALL take that one column and a tall widget SHALL keep its height.

#### Scenario: Mixed sizes keep their order

- **WHEN** a small widget follows a wide widget that does not fit on the current row
- **THEN** the small widget is placed after the wide widget, and the widget before the wide one grows into the gap

#### Scenario: The default layout in a 1280px window

- **WHEN** a user opens Home in a window 1280px wide with the Home sidebar shown and the default layout
- **THEN** Quick actions, Run history and Recordings each reach the trailing edge of the grid, and no cell of the grid is empty

#### Scenario: A widget grows without changing size

- **WHEN** a user in edit mode moves or resizes a widget so that another is drawn larger than its size
- **THEN** no cell of the grid is empty, and the larger widget still shows its own size as the one chosen

#### Scenario: One column

- **WHEN** the overview fits only one column
- **THEN** every widget, including a wide one, takes that column in the stored order

## ADDED Requirements

### Requirement: Quick actions leaves no button alone

The Quick actions widget SHALL show its buttons on one line when they fit, and otherwise on as few lines as they need, as even in width as possible, so that Settings does not stand alone under a full line.

#### Scenario: A 1280px window

- **WHEN** a user opens Home in a window 1280px wide with the Home sidebar shown and the default layout
- **THEN** all five quick actions are on one line

#### Scenario: Two columns wide

- **WHEN** Quick actions is two columns wide beside another widget and its buttons do not fit on one line
- **THEN** they stand on two lines, and Settings shares the second with another

#### Scenario: A phone

- **WHEN** a user opens Home 390px wide
- **THEN** Settings shares its line with another quick action, and nothing scrolls sideways
