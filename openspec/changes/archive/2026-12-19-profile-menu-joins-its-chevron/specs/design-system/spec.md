## ADDED Requirements

### Requirement: A menu can grow out of any button, and a long one searches

The package SHALL export `Menu`, the menu `MenuButton` opens, taking the button it grows out of as an anchor, so a button the package did not draw opens the same joined menu. A menu item MAY carry its own mark in the icon slot and a group. A menu of more than seven items SHALL start with a search field that matches anywhere in an item's label, detail or group, and SHALL show its group headings. The kitchen sink SHALL show a long menu and a menu from a plain button.

#### Scenario: A menu from a plain button

- **WHEN** a `Menu` is opened with an anchor to a plain button in a window at least 600px wide
- **THEN** it is joined to that button as one shape, and the button is marked joined

#### Scenario: A short menu

- **WHEN** a menu has seven items
- **THEN** it has no search field

#### Scenario: A long menu

- **WHEN** a menu has eight items and the user types part of one's label or detail
- **THEN** only matching items show, under their group headings, and Escape clears the search before a second Escape closes the menu

#### Scenario: Keys in a long menu

- **WHEN** the search field has focus and the user presses ArrowDown, or Enter
- **THEN** ArrowDown moves to the first item and ArrowUp from it returns to the field, and Enter chooses the first usable match

#### Scenario: Nothing matches

- **WHEN** what is typed matches no item
- **THEN** the menu says "Nothing matches."
