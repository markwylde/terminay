## ADDED Requirements

### Requirement: A button's panel bleeds into it, with no caret

From 600px of window, a panel opened from a button SHALL meet the button's edge with no gap, continue one side of the button, and square the button's joined corners, the button taking the panel's fill. It SHALL NOT draw a caret, arrow or pointer at its button, and SHALL NOT float apart from it. When it does not fit below, it SHALL open above, joined at the button's top edge.

#### Scenario: A popover from a header button bleeds into it
- **WHEN** the notifications, connection or desktop button in the window header is pressed in a window at least 600px wide
- **THEN** its panel's top edge is on the button's bottom edge, one side is in line with one side of the button, the button's lower corners are square, and no caret or arrow is drawn

#### Scenario: A ⋯ menu bleeds into its button
- **WHEN** the ⋯ button of a folder row or of the workflow panel is pressed in a window at least 600px wide
- **THEN** its menu opens joined to that button with no gap and no caret, not at the point that was clicked

#### Scenario: A menu near the bottom opens upwards, still joined
- **WHEN** a button near the bottom of the window opens a menu that does not fit below it
- **THEN** the menu opens above, its bottom edge on the button's top edge, and the button's upper corners are square

#### Scenario: Every open button is joined
- **WHEN** any button that opens a panel has it open in a window at least 600px wide
- **THEN** the button is marked joined to that panel

### Requirement: The rules forbid carets and checks enforce it

The design rules, the visual guide and the agent skill SHALL state that a panel opened from a button bleeds into it, is built on the shared popup, and never uses a caret or arrow pointing at it. The design system's rules test SHALL fail when a product stylesheet gives a `::before` or `::after` a caret's shape, and the end-to-end suite SHALL check that each button-opened panel it opens is joined to its button.

#### Scenario: A caret is caught
- **WHEN** a product stylesheet adds a `::before` or `::after` rotated 45 degrees or drawn as a border triangle on a menu, popover, dropdown or open-state selector
- **THEN** the rules test fails and names the file and selector

#### Scenario: A detached panel is caught
- **WHEN** an end-to-end test opens a panel from a button and the panel floats apart from it or the button is not marked joined
- **THEN** the test fails, naming the panel

### Requirement: One popup at a time, unless opened from inside one

Only one popup SHALL be open at a time, except that a popup opened from a button inside an open popup stacks on it. Escape and a press outside SHALL close the topmost first. A menu the operating system draws, such as the native application menu, is outside the package.

#### Scenario: A menu inside a popover
- **WHEN** a popover is open and a button inside it opens a menu
- **THEN** the menu opens joined to that button with the popover still open, and Escape closes the menu first and then the popover

#### Scenario: Another button's popup replaces the open one
- **WHEN** a popup is open and a button outside it opens another
- **THEN** the first closes and only the second is open

### Requirement: A popup holding a panel keeps the keyboard in the panel

A popup holding a panel rather than menu items SHALL keep Tab and Shift+Tab inside the panel, cycling among its controls, and SHALL let shortcut chords with Ctrl, Alt or Meta reach the window.

#### Scenario: Tab inside a card
- **WHEN** a popover holding several buttons is open and Tab is pressed on its last control
- **THEN** focus moves to its first control and the popover stays open

#### Scenario: A shortcut while a popover is open
- **WHEN** a popover is open and a window shortcut with Ctrl, Alt or Meta is pressed
- **THEN** the window's shortcut runs

## MODIFIED Requirements

### Requirement: Menus and choices are one shape with their button

Every menu, choice, dropdown or popover that a button opens SHALL be drawn by the package's popup, anchored to that button. Under 600px of window it SHALL open as a titled sheet at the bottom. From 600px of window it SHALL open joined to its button, as one fill and outline. Escape, Back, Close and pressing outside SHALL dismiss it and return focus to its button. A menu opened by right-click or long press opens at the pointer instead.

#### Scenario: Keyboard use
- **WHEN** a menu is open and the arrow keys, Home, End, Enter or a letter is pressed
- **THEN** focus moves among the options, and Enter chooses one and returns focus to the button

#### Scenario: Long choice
- **WHEN** a choice has more than seven options
- **THEN** its list has a search field, and Escape clears the search before it closes the list

#### Scenario: A right-click menu
- **WHEN** a row is right-clicked
- **THEN** its menu opens at the pointer, since no button opened it

#### Scenario: A header popover on a narrow window
- **WHEN** the notifications, connection or desktop button is pressed in a window under 600px wide
- **THEN** its panel opens as a titled sheet at the bottom, and closing it returns focus to the button

### Requirement: The popup is a shared part

The package SHALL export the popup that menus, choices and every other button-anchored popover are built on: a panel joined to its button as one shape, and a titled sheet at the bottom under 600px of window. It SHALL hold any content, not only menu items. It SHALL hold focus while open, close on Escape or a press outside, and return focus to its button. The kitchen sink SHALL show it.

#### Scenario: A popup under a button
- **WHEN** a button opens a popup in a pane at least 600px wide
- **THEN** the popup is joined to the button with no gap, and Escape closes it and returns focus to the button

#### Scenario: A popup holding a card
- **WHEN** a button opens a popover that holds a card, a list with its own buttons, or a form rather than menu items
- **THEN** it is the same joined popup, and its content keeps its own controls

#### Scenario: A popup follows its button into another window
- **WHEN** a panel has been moved into another window and a button in it opens a popup
- **THEN** the popup opens in that window, joined to the button
