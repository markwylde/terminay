## ADDED Requirements

### Requirement: A reopened trigger sheet is current

A sheet whose form has no unsaved changes SHALL show the trigger as it is when the sheet is opened again, including changes made while it was closed. A form whose fields all read as they did when it was loaded has no unsaved changes. A sheet with unsaved changes SHALL keep them.

#### Scenario: Reopening a trigger that changed while closed

- **WHEN** a user closes the sheet of an enabled trigger without editing it, the trigger is switched off in the table and its prompt is rewritten, and the user opens it again
- **THEN** the sheet shows the trigger switched off with the new prompt, and saving another edit keeps both

#### Scenario: An edit that was undone

- **WHEN** a user changes a field, changes it back, closes the sheet, and opens it again after the trigger changed
- **THEN** the sheet shows the trigger as it is now

#### Scenario: Keeping unsaved edits

- **WHEN** a user closes the sheet of a saved trigger with unsaved edits, the trigger changes, and the user opens it again
- **THEN** the sheet shows the unsaved edits
