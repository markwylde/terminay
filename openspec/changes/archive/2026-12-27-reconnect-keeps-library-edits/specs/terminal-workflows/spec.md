## ADDED Requirements

### Requirement: Unsaved workflow template edits survive a reconnect
When the connection to the server being edited is replaced, the workflow template editor SHALL keep every unsaved edit and SHALL send over the new connection what a save did not deliver. A prompt the caret is in SHALL NOT be sent until it is left. The window SHALL NOT say Saved while an edit is not stored. When the workspace is mounted again, Settings SHALL be shown again with the unsaved edits. Edits for one server SHALL NOT be shown or sent for another.

#### Scenario: A save the connection did not take
- **WHEN** a template edit fails to save because the connection closed and the server is reached again
- **THEN** the edit is sent over the new connection and the window says Saved

#### Scenario: Typing a prompt through a reconnect
- **WHEN** the connection is replaced while the user is still typing a prompt
- **THEN** the typed prompt stays and is stored once the field is left
