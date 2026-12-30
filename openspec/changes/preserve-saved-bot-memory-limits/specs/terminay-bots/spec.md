## MODIFIED Requirements

### Requirement: A bot's limits save on their own
The CPUs, Memory and Processes limits SHALL have no Save button. The Memory field SHALL show a GiB value that reads back as the saved byte count. Opening the form SHALL leave the saved limits intact. A changed limit SHALL be saved a second after the last key, when its field is left, or on Enter. A wrong value SHALL save nothing, say why on its field and be marked not saved. A save the server refuses SHALL keep what was typed and offer Try again.

#### Scenario: Viewing a saved fractional memory limit
- **WHEN** a user opens Environment with 256 MiB saved and leaves the limits untouched
- **THEN** the Memory field shows 0.25 GiB and sends no settings update

#### Scenario: Editing CPUs with a fractional memory limit
- **WHEN** a user changes CPUs while a fractional memory limit is saved and leaves Memory untouched
- **THEN** the save updates CPUs and preserves the exact memory byte count

#### Scenario: Editing the memory limit
- **WHEN** a user enters 1.25 GiB in the Memory field and leaves it
- **THEN** the limit is saved as 1,342,177,280 bytes

#### Scenario: Reopening a saved decimal memory limit
- **WHEN** a user opens Environment with 322,122,547 bytes saved
- **THEN** the Memory field shows 0.3 GiB and sends no settings update

#### Scenario: Leaving a changed field
- **WHEN** a user changes CPUs from 2 to 4 and moves to another field
- **THEN** the limits are saved with 4 CPUs and no button was pressed

#### Scenario: A pause in typing
- **WHEN** a user changes Processes to 256 and types nothing for a second
- **THEN** the limits are saved with 256 processes while focus stays in the field

#### Scenario: A wrong value
- **WHEN** a user types 0 in CPUs and leaves the field
- **THEN** nothing is saved, the field says CPUs must be more than 0 and the card says the limits are not saved
