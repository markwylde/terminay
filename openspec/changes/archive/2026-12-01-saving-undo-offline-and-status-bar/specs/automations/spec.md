## ADDED Requirements

### Requirement: A failed refresh keeps the automations on show
When reading a server's automations fails after they were read before, the Automations section, an automation and a run SHALL keep showing what was read. A notice above SHALL say the automations may be out of date, when they were last loaded and why, and SHALL offer Retry. The notice SHALL go when a read works. A server whose automations were never read SHALL show that they are unavailable, with Try again.

#### Scenario: The server cannot be read
- **WHEN** two automations are listed and a later read fails
- **THEN** both stay listed under "These automations may be out of date", with the time they were last loaded and Retry

#### Scenario: The read works again
- **WHEN** a read succeeds
- **THEN** the notice goes

#### Scenario: Never read
- **WHEN** the first read of a server's automations fails
- **THEN** the section says this server's automations are unavailable and offers Try again

### Requirement: Deleting an automation offers Undo
Where the Automations list is a page, Delete automation SHALL ask nothing: the automation's tab closes, the list comes forward without it and a toast offers Undo for 10 seconds. The server SHALL be told only when the toast goes. Undo SHALL put the automation back with its history. A refused deletion SHALL put it back and say why. Where the list cannot show the toast, Delete SHALL ask through the shared confirmation.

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

#### Scenario: A list with no toast
- **WHEN** a user deletes an automation on a phone, whose Automations page has no toast
- **THEN** the workspace asks "Delete Nightly build?" and nothing is deleted until the user confirms

## REMOVED Requirements

### Requirement: Deleting an automation asks through the shared confirmation
**Reason**: The deletion can be held back, so it offers Undo instead of asking (rule 32).
**Migration**: See "Deleting an automation offers Undo". The confirmation remains where the list cannot show a toast.
