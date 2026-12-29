## MODIFIED Requirements

### Requirement: The editor's Save always answers
Save SHALL stay enabled while the form can be edited. The editor SHALL focus a locally refused field and show its error on that field. A blank Name SHALL stop submission, retain the draft, and bring the field and its accessible error description into view together. A server refusal SHALL appear above the form in the server's words, except a conflict governed by **Saving keeps changes made elsewhere**.

#### Scenario: A cooldown that is not a number
- **WHEN** a user types "soon" as the cooldown and presses Save
- **THEN** the cooldown field says it must be a whole number of seconds and has focus, and nothing is sent

#### Scenario: Creating an automation with an empty name
- **WHEN** a user leaves Name empty or enters only whitespace, fills the other fields with valid values, and presses Create automation from the bottom of the form
- **THEN** Name and its inline error are visible together, Name has focus and is described by “Enter a name for this automation.”, the draft retains its values, and nothing is sent
- **AND** supplying a valid name clears the error and allows the original draft to be saved

#### Scenario: Clearing the name in an existing automation
- **WHEN** a user clears the Name of an existing automation and submits the editor
- **THEN** the editor shows and focuses Name with the same inline error, keeps other unsaved edits, and does not change the saved automation
- **AND** supplying a valid name allows the edits to be saved
