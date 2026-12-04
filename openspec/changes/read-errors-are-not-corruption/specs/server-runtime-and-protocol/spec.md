## ADDED Requirements

### Requirement: A failed read is not corrupt state

A state file SHALL be judged corrupt only from content that was read in full: blank, unparseable, or failing validation. When reading a state file or its previous committed copy fails with a filesystem error other than the file not existing, the load SHALL fail with a read error that carries the original system error as its cause. No file SHALL be moved aside, no previous copy SHALL be loaded in its place, no store SHALL be emptied or reset, and no recovery notice SHALL be given. Nothing SHALL write that store during the same run as though it were empty, and the user SHALL NOT be offered to start it fresh.

#### Scenario: Too many open files while reading paired devices

- **WHEN** reading the paired remote device list fails because the process has too many open files
- **THEN** the load fails with that error, the list is not moved aside, no device loses its pairing, and no reset notice is shown

#### Scenario: Read error on canonical settings with a valid previous copy

- **WHEN** reading the server settings fails with an input/output error and a valid previous copy exists
- **THEN** the load fails with that error, the current settings file stays in place, and the previous copy is not loaded or restored

#### Scenario: Read error on the previous copy

- **WHEN** a canonical file is missing or corrupt and reading its previous copy fails with a permission error
- **THEN** the load fails with that error and neither file is moved aside, even if the user chose to start that state fresh

#### Scenario: Read error on a rebuildable record

- **WHEN** reading a session-holder record fails with an input/output error
- **THEN** the record is not moved aside, no rebuild is reported, and the holder it names is not treated as gone

#### Scenario: A write after a failed load

- **WHEN** reading the push enrolments, a provider vault scope, MCP capability digests, forge settings, worktree prompt preferences, or the recording-roots index fails with a read error
- **THEN** nothing saves that file over its unread content during the same run

#### Scenario: Desktop startup read error

- **WHEN** Desktop cannot read one of its startup settings files because of a read error
- **THEN** the startup recovery offers Retry, does not offer Start fresh, and gives no started-fresh notice

#### Scenario: Retry after the condition clears

- **WHEN** a load failed with a read error and the condition has since cleared
- **THEN** loading again reads the unchanged file and returns its content
