## ADDED Requirements

### Requirement: Deleting a custom profile offers Undo
Deleting a custom profile that nothing refers to SHALL ask nothing: the profile leaves the list and a toast offers Undo for 10 seconds. The server SHALL be told only when the toast goes. Undo SHALL put the profile back unchanged, in its place. A refused deletion SHALL put it back and say why. Reset shell profiles SHALL still ask first.

#### Scenario: Deleting a profile
- **WHEN** a user chooses Delete from the More menu of the custom profile "Deploy shell"
- **THEN** nothing is asked, the list no longer shows it and a toast reads "Deploy shell deleted." with Undo

#### Scenario: Undo
- **WHEN** the user presses Undo
- **THEN** "Deploy shell" is listed again with the same target, arguments and environment

#### Scenario: The toast goes
- **WHEN** the toast is closed or its time runs out
- **THEN** the profile is deleted from the server and is not listed when Settings is opened again
