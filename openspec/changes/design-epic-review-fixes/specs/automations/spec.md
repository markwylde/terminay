## MODIFIED Requirements

### Requirement: Deleting an automation offers Undo
Delete automation SHALL ask nothing, on a wide window and on a phone alike: the automation's tab closes, the list comes forward without it and a toast on the list's page offers Undo for 10 seconds. On a phone the toast SHALL sit along the bottom edge of the Automations page, on its 16px ruler. The server SHALL be told only when the toast goes. Undo SHALL put the automation back with its history. A refused deletion SHALL put it back and say why. Where the list cannot be brought on screen to show the toast, Delete SHALL ask through the shared confirmation.

#### Scenario: Deleting from the More menu
- **WHEN** a user chooses Delete automation from the More menu of "Nightly build"
- **THEN** nothing is asked, the list shows no "Nightly build" and a toast reads "Nightly build deleted." with Undo

#### Scenario: Undo
- **WHEN** the user presses Undo on that toast
- **THEN** "Nightly build" is listed again with the same runs, and the server was never told to delete it

#### Scenario: The toast goes
- **WHEN** the toast is closed or its time runs out
- **THEN** the automation is deleted on the server, and tabs that held edits to it close and say so

#### Scenario: The server refuses
- **WHEN** the server refuses the deletion
- **THEN** the automation is listed again under a notice that says it was not deleted and why

#### Scenario: Deleting on a phone
- **WHEN** a user chooses Delete automation from the More menu of "Nightly build" on a phone
- **THEN** nothing is asked, the Automations page comes back without "Nightly build", and a toast along its bottom edge reads "Nightly build deleted." with Undo

#### Scenario: Undo on a phone
- **WHEN** the user presses Undo on that toast on a phone
- **THEN** "Nightly build" is listed again and its tab counts are as they were

#### Scenario: No list to show the toast
- **WHEN** the Automations list cannot be brought on screen when an automation is deleted
- **THEN** the workspace asks "Delete Nightly build?" and nothing is deleted until the user confirms
