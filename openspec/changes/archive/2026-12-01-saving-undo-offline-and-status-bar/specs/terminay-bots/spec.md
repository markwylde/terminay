## ADDED Requirements

### Requirement: A failed refresh keeps the bots on show
When listing a server's bots fails after they were listed before, the Bots section SHALL keep showing the bots it has. A notice SHALL say the bots may be out of date, when they were last loaded and why, and SHALL offer Retry. The notice SHALL go when listing works. A server whose bots were never listed SHALL say it could not list its bots, with Try again.

#### Scenario: The list cannot be refreshed
- **WHEN** three bots are listed and a later listing fails
- **THEN** the three bots stay listed under "These bots may be out of date", with the time they were last loaded and Retry

#### Scenario: Never listed
- **WHEN** the first listing fails
- **THEN** the section says the server could not list its bots and offers Try again

### Requirement: Deleting a memory offers Undo
Deleting a memory in the Memories tab SHALL ask nothing: the memory leaves the list and a toast offers Undo for 10 seconds. Its file SHALL be removed only when the toast goes. Undo SHALL put the memory back unchanged. A refused deletion SHALL put it back and say why.

#### Scenario: Deleting a memory
- **WHEN** a user presses Delete on the memory "Deploy notes"
- **THEN** nothing is asked, the list no longer shows it and a toast reads "Deploy notes deleted." with Undo

#### Scenario: Undo
- **WHEN** the user presses Undo
- **THEN** "Deploy notes" is listed again with the same text

#### Scenario: The toast goes
- **WHEN** the toast is closed or its time runs out
- **THEN** the file is removed from the bot's home

### Requirement: A bot's limits save on their own
The CPUs, Memory and Processes limits SHALL have no Save button. A changed limit SHALL be saved a second after the last key, when its field is left, or on Enter. A wrong value SHALL save nothing, say why on its field and be marked not saved. A save the server refuses SHALL keep what was typed and offer Try again.

#### Scenario: Leaving a changed field
- **WHEN** a user changes CPUs from 2 to 4 and moves to another field
- **THEN** the limits are saved with 4 CPUs and no button was pressed

#### Scenario: A pause in typing
- **WHEN** a user changes Processes to 256 and types nothing for a second
- **THEN** the limits are saved with 256 processes while focus stays in the field

#### Scenario: A wrong value
- **WHEN** a user types 0 in CPUs and leaves the field
- **THEN** nothing is saved, the field says CPUs must be more than 0 and the card says the limits are not saved

## MODIFIED Requirements

### Requirement: A bots form's button always answers
Create bot, Create memory, a sign-in token's Save and a trigger's Save SHALL be enabled whenever their form is shown. Pressing one while a field is missing or wrong SHALL save nothing, say what is wrong on that field, and move focus to the first such field.

#### Scenario: Creating a bot without a name
- **WHEN** a user presses Create bot with the name empty
- **THEN** no bot is created, the Name field says a name is needed, and focus is in the Name field

#### Scenario: Saving a token with nothing pasted
- **WHEN** a user presses Save on a sign-in token with its value empty
- **THEN** nothing is saved, the field says to paste the value, and focus is in the field
