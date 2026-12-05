## MODIFIED Requirements

### Requirement: Atomic save on disk

Save SHALL declare the expected disk revision and write atomically using a temporary file plus replace. A failed write SHALL leave both the disk bytes and the retained draft unchanged.

#### Scenario: Successful atomic save

- **WHEN** a save with the expected disk revision succeeds
- **THEN** the target is replaced only after the bounded write succeeds

#### Scenario: Failed write

- **WHEN** the bounded write fails
- **THEN** the disk bytes and the retained draft are unchanged

#### Scenario: Save of a file name at the platform's name limit

- **WHEN** a user saves a file whose name is at the platform's maximum name length
- **THEN** the save succeeds
- **AND** the target holds the saved content with no temporary file left beside it
