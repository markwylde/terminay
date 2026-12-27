## ADDED Requirements

### Requirement: Saving keeps changes made elsewhere

Saving an automation's editor SHALL NEVER overwrite a change made to that automation since the editor read it, whether made on another client, in another tab or by an agent. When the automation has changed, the server SHALL NOT be written, and the editor SHALL stay open with what was typed, say that the automation changed elsewhere, and offer to load the newer copy in place of what was typed. A save of a deleted automation SHALL NOT recreate it. A change to another automation SHALL NOT stop a save unless automations keep changing while it is sent, in which case the editor SHALL say that nothing was saved.

#### Scenario: Changed and disabled on another client

- **WHEN** a user saves a new name in an editor opened before another client changed the automation's command and disabled it
- **THEN** the automation keeps the new command and stays disabled, and the editor says it changed elsewhere and keeps the typed name

#### Scenario: Loading the newer copy

- **WHEN** the user loads the newer copy from that notice
- **THEN** the editor shows the automation as it now is, and saving it works

#### Scenario: Another automation changed

- **WHEN** a user saves an editor after a different automation was changed
- **THEN** the automation is saved without a notice

#### Scenario: Deleted before saving

- **WHEN** a user saves an editor whose automation another client has just deleted
- **THEN** the automation is not recreated

## MODIFIED Requirements

### Requirement: The editor's Save always answers
The editor's Save SHALL never be disabled while the form can be edited. Pressing it with a value the form cannot send SHALL show the reason on that field and move focus there. A refusal from the server SHALL be shown above the form in the server's words, except a refusal because automations changed, which **Saving keeps changes made elsewhere** governs.

#### Scenario: A cooldown that is not a number
- **WHEN** a user types "soon" as the cooldown and presses Save
- **THEN** the cooldown field says it must be a whole number of seconds and has focus, and nothing is sent
