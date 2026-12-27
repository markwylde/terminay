## ADDED Requirements

### Requirement: Unsaved macro edits survive a reconnect
When the connection to the server being edited is replaced, the macro editor SHALL keep every unsaved edit and SHALL send over the new connection what a save did not deliver. Text in the field the caret is in SHALL NOT be sent until it is left, and closing the editor leaves it. The window SHALL NOT say Saved while an edit is not stored. Edits for one server SHALL NOT be shown or sent for another.

#### Scenario: Typing through a reconnect
- **WHEN** the connection is replaced while the user is still typing a script
- **THEN** the typed script stays, the window says it is not saved, and leaving the field stores it

#### Scenario: A save the connection did not take
- **WHEN** a save fails or is unanswered because the connection closed, and the server is reached again
- **THEN** the edits are sent over the new connection and the window says Saved

#### Scenario: Workspace mounted again
- **WHEN** the workspace remounts while a macro has unsaved edits
- **THEN** Settings is shown again with those edits and they are sent

#### Scenario: A refused reset
- **WHEN** resetting the macros fails because the connection closed
- **THEN** the reset is not run again until the user chooses Try again
