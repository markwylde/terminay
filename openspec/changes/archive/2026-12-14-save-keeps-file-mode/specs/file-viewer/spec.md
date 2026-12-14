## ADDED Requirements

### Requirement: Saving keeps the file's mode

A save SHALL leave the file with the permission bits (owner, group and other read, write and execute) it had before the save, whatever the server's umask. The setuid, setgid and sticky bits SHALL NOT be carried onto the saved file. A sparse save SHALL keep the mode in the same way as a full save.

#### Scenario: Saving an executable script

- **WHEN** a user edits and saves a file whose mode is 0755
- **THEN** the file holds the saved content and its mode is still 0755

#### Scenario: Saving a group-writable file

- **WHEN** a user saves a file whose mode is 0664 on a server whose umask is 022
- **THEN** the file's mode is still 0664

#### Scenario: Sparse save of a group-writable file

- **WHEN** a sparse save edits a file whose mode is 0664 on a server whose umask is 022
- **THEN** the file's mode is still 0664

#### Scenario: Saving a file with a setuid bit

- **WHEN** a user saves a file whose mode is 4755
- **THEN** the file's mode is 0755

### Requirement: A save never widens who can read the file

A save SHALL NOT let anyone read or write the file who could not before. While a save of an existing file is being written, its temporary file SHALL be readable and writable by its owner only. When the saved file's group differs from the original's, its group bits SHALL be no wider than the original's other bits.

#### Scenario: Saving a file owned by another group

- **WHEN** a user whose group is `staff` saves a file whose mode is 0640 and whose group is `finance`
- **THEN** the saved file's mode is 0600

#### Scenario: Temporary file while a save is written

- **WHEN** a user saves a file whose mode is 0664
- **THEN** the temporary file written beside it is mode 0600 until it replaces the file
