## MODIFIED Requirements

### Requirement: HEX mode

HEX mode SHALL be a virtualized byte editor providing offsets, configurable bytes per row, hexadecimal and ASCII columns, selection and byte editing, ranged reads, and the shared draft and dirty state. HEX saves SHALL preserve the draft's exact bytes and enforce the shared save checks. It SHALL render visible rows plus bounded overscan rather than one DOM node per byte, and SHALL be the preferred fallback for binary data that cannot be previewed safely.

#### Scenario: Editing bytes

- **WHEN** a user edits a byte in HEX mode
- **THEN** the change is applied to the shared draft and the panel becomes dirty

#### Scenario: Binary fallback

- **WHEN** binary data cannot be previewed safely
- **THEN** HEX is the preferred fallback mode

#### Scenario: Large binary rendering

- **WHEN** a large binary file is displayed in HEX mode
- **THEN** only visible rows plus bounded overscan are rendered

#### Scenario: Saving edited bytes

- **WHEN** a user changes a byte in HEX mode and saves a draft that fits the connection's file edit limits
- **THEN** the saved file contains the exact edited bytes and preserves every other byte
- **AND** the panel clears dirty state if the draft has not changed during the save

#### Scenario: Saving against a changed disk revision

- **WHEN** the file changes on disk after a user edits it in HEX mode and the user attempts to save against the earlier disk revision
- **THEN** the save reports a conflict, the on-disk change is preserved, and the HEX draft remains available

#### Scenario: Editing a text file with a byte order mark in HEX

- **WHEN** a user opens a UTF-8 text draft with a leading byte order mark in HEX and edits a byte after the mark
- **THEN** the byte's offset includes the byte order mark and saving preserves the mark
