## MODIFIED Requirements

### Requirement: Performant text engine behaviour

The Performant engine SHALL read text in ranges, render visible lines plus bounded overscan, support selection, cursor movement, editing, scrolling, and line numbers, SHALL NOT create one in-memory string for a multi-gigabyte file, and SHALL read and write through the shared draft model.

For a project-root file, the server SHALL resolve text metadata and line reads against the current project root.

#### Scenario: Multi-gigabyte file

- **WHEN** a multi-gigabyte file is opened in Performant text mode
- **THEN** it is read in ranges with visible lines plus bounded overscan and no single in-memory string for the whole file

#### Scenario: Editing in Performant mode

- **WHEN** a user edits in Performant text mode
- **THEN** the edit reads and writes through the shared draft model

#### Scenario: Opening a file after the project root changes

- **WHEN** the project root changes and a file opens in Performant text mode at a path shared by the previous and current roots
- **THEN** its text metadata and lines come from the current project root

#### Scenario: A path exists under only one root

- **WHEN** the project root changes and a Performant text request names a path that exists under only one of the two roots
- **THEN** a path in the current root opens and a path unique to the previous root is refused as missing

#### Scenario: A project is closed and opened again

- **WHEN** a project closes after a Performant text read
- **THEN** its project-root text requests are refused while the project is closed
- **AND** when the project opens again, its text metadata and lines are resolved from the root it opens with
