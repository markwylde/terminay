## ADDED Requirements

### Requirement: A reopened trigger sheet is current

A sheet whose form has no unsaved changes SHALL show the trigger as it is, including changes made while the sheet was closed or since it was opened. A form has no unsaved changes while every value it holds, including one typed for a source since switched away from, is as it was loaded. A sheet with unsaved changes SHALL keep them.

#### Scenario: Reopening a trigger that changed while closed

- **WHEN** a user closes the sheet of an enabled trigger without editing it, the trigger is switched off in the table and its prompt is rewritten, and the user opens it again
- **THEN** the sheet shows the trigger switched off with the new prompt, and saving another edit keeps both

#### Scenario: Opened before the table has caught up

- **WHEN** a user switches a trigger off and opens its sheet before the table has been read again
- **THEN** the sheet shows the trigger switched off once it has been

#### Scenario: An edit that was undone

- **WHEN** a user changes a field, changes it back, closes the sheet, and opens it again after the trigger changed
- **THEN** the sheet shows the trigger as it is now

#### Scenario: Keeping unsaved edits

- **WHEN** a user closes the sheet of a saved trigger with unsaved edits, the trigger changes, and the user opens it again
- **THEN** the sheet shows the unsaved edits
