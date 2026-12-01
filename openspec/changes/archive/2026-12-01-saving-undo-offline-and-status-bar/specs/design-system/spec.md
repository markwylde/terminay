## ADDED Requirements

### Requirement: A toast says when it left without Undo
A toast SHALL be able to tell its caller once that it has left without Undo being pressed: its time ran out, it was closed, another toast took its place, or its page went away. It SHALL NOT say so after Undo. The kitchen sink SHALL show a removal that is sent only then.

#### Scenario: Closing the toast
- **WHEN** a toast with Undo is closed
- **THEN** its caller is told once that the toast left

#### Scenario: Undo
- **WHEN** Undo is pressed
- **THEN** the caller's undo runs and it is never told that the toast left

### Requirement: The lost strip can add a detail, and a clock time is written one way
The lost strip SHALL accept one more sentence after "Reconnecting.", for the latest attempt's error. The package SHALL offer one function that writes a time of day as hours and minutes, and the strip's "since" SHALL be written with it. The kitchen sink SHALL show the strip with and without the detail.

#### Scenario: An attempt's error
- **WHEN** the lost strip is given the detail "The server did not answer."
- **THEN** it reads "Offline since 12:04. Reconnecting. The server did not answer."

### Requirement: The popup is a shared part
The package SHALL export the popup that menus and choices are built on: a panel joined to its button as one shape, and a titled sheet at the bottom under 600px. It SHALL hold focus while open, close on Escape or a press outside, and return focus to its button. The kitchen sink SHALL show it.

#### Scenario: A popup under a button
- **WHEN** a button opens a popup in a pane at least 600px wide
- **THEN** the popup is joined to the button with no gap, and Escape closes it and returns focus to the button
