## ADDED Requirements

### Requirement: Recordings screens are built from shared parts in cards
The Recordings section of Home and the Recordings window SHALL be built from the shared parts. The search SHALL be the first row of the card above the recordings. Each day SHALL have its name above a card holding one row for each recording, with the project's colour as its mark and its time, length and size as detail. A recording that did not simply finish SHALL show one of the shared status words with its state as detail. Replay and Delete SHALL be offered from a More menu on the row, and Delete SHALL ask through the shared confirmation. The player's own drawing SHALL be unchanged.

#### Scenario: A day of recordings
- **WHEN** a user opens Recordings with three recordings made today
- **THEN** a card named Today holds three rows, each with its colour mark, title, time, length and size

#### Scenario: An interrupted recording
- **WHEN** a recording was cut short by the server stopping
- **THEN** its row reads Stopped, interrupted

#### Scenario: Deleting from the row
- **WHEN** a user chooses Delete from a recording's More menu
- **THEN** the workspace asks before deleting and names the recording
