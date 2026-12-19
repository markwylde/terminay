## ADDED Requirements

### Requirement: Context menus are built one way
A context menu opened at the pointer SHALL list its destructive items last, after one line, in whatever order its caller gives them, and SHALL keep the caller's order otherwise. It SHALL NOT draw a line first, last, next to another line, or between destructive items. When any item has an icon, every item SHALL keep the same icon slot, so labels line up; when none has, there SHALL be no slot. An item's keyboard shortcut SHALL sit at the end of its row. An item that does nothing but open another menu SHALL end in a mark pointing to the right and SHALL be announced as opening a menu, unless its label ends in an ellipsis because it asks something before it acts.

#### Scenario: A destructive item given in the middle
- **WHEN** a menu is given Rename, a destructive Delete, a line and Copy path
- **THEN** it shows Rename, a line, Copy path, a line and Delete, in that order

#### Scenario: Several destructive items
- **WHEN** a menu is given two destructive items with other items or lines between them
- **THEN** both are last, in the order given, with one line above the first and none between them

#### Scenario: Only destructive items
- **WHEN** every item of a menu is destructive
- **THEN** no line is drawn

#### Scenario: Stray lines
- **WHEN** a menu is given a line first, a line last, or two lines together
- **THEN** it draws no line first or last, and one line where there were two

#### Scenario: Some items have icons
- **WHEN** one item of a menu has an icon and another has none
- **THEN** both labels start at the same horizontal position

#### Scenario: No item has an icon
- **WHEN** no item of a menu has an icon
- **THEN** labels start at the row's edge, with no empty slot

#### Scenario: An item with a shortcut
- **WHEN** an item has a keyboard shortcut
- **THEN** the shortcut is drawn at the end of its row, after the label

#### Scenario: An item that opens another menu
- **WHEN** a menu holds an item that opens another menu
- **THEN** that item ends in a mark pointing to the right, and assistive technology is told it opens a menu
