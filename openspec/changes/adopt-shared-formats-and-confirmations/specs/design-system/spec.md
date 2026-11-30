## ADDED Requirements

### Requirement: The design root wraps the workspace window
The workspace window SHALL render inside one design root, so any screen can use the shared parts and their overlays. A screen that uses none of them SHALL look and behave as it does without the root: the package SHALL style only its own parts, pages and overlay layer. Shared overlays SHALL open above every other layer in the window.

#### Scenario: A screen not built from shared parts
- **WHEN** a screen that uses no shared part is shown
- **THEN** its text, boxes, focus rings and buttons are styled only by its own rules

#### Scenario: A shared part on an older screen
- **WHEN** a shared button or dialog is used on a screen with its own element styles
- **THEN** the part looks as it does in the kitchen sink

### Requirement: Product screens word sizes and times one way
Every product screen SHALL word file sizes, ages, coming times and durations with the shared formatters. A screen MAY say "—" or "Unknown" where there is no value. Live clocks, latencies in milliseconds, and limits stated in settings are not covered.

#### Scenario: The same file on two screens
- **WHEN** a 1,048,576-byte file is listed in the status bar, a bot's files and a recording row
- **THEN** each says "1 MB"

#### Scenario: Ages
- **WHEN** a notification, a bot session and a pull request are each three minutes old
- **THEN** each says "3m"

### Requirement: Product confirmations use the shared dialog
A product screen SHALL ask before a destructive or irreversible action only through the shared confirmation, and SHALL NOT open a browser dialog. The title SHALL name the thing, the body SHALL say what is lost or what happens, and the confirming button SHALL carry the action's verb. A failure SHALL be reported where the screen reports errors, not as a dialog.

#### Scenario: Deleting a file
- **WHEN** the user deletes `build.log` from the file explorer
- **THEN** a dialog titled "Delete build.log?" opens with focus on Cancel and a "Delete" button

#### Scenario: Closing a busy terminal
- **WHEN** the user closes a terminal with a running process
- **THEN** a dialog titled "Close this terminal?" says the process ends, with a "Close" button

#### Scenario: Declining
- **WHEN** the user presses Cancel or Escape
- **THEN** nothing is deleted or closed and focus returns to where it was
