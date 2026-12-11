## ADDED Requirements

### Requirement: Text saves keep the file's encoding bytes

A whole-file text save SHALL change only the bytes that encode the characters the user changed. A file that begins with a UTF-8 byte order mark SHALL keep that mark when saved from Text or Documentation, and the mark SHALL NOT appear as a character in the editor. A file without a byte order mark SHALL NOT gain one.

#### Scenario: Saving a file with a byte order mark

- **WHEN** a user opens a UTF-8 file that begins with the bytes `EF BB BF`, changes one character in Text and saves
- **THEN** the file on disk still begins with `EF BB BF`, every other byte is unchanged apart from the edited character, and the editor never showed the mark as a character

#### Scenario: Saving a Markdown file with a byte order mark from Documentation

- **WHEN** a user edits a BOM-prefixed Markdown file in Documentation and the edit is saved
- **THEN** the file on disk still begins with `EF BB BF`

#### Scenario: Clearing a file with a byte order mark

- **WHEN** a user deletes all the text of a BOM-prefixed file and saves
- **THEN** the file on disk contains only `EF BB BF`

#### Scenario: Saving a file without a byte order mark

- **WHEN** a user opens a valid UTF-8 file that does not begin with a byte order mark, edits it and saves
- **THEN** the saved file does not begin with a byte order mark

### Requirement: The check after a text save covers the byte order mark

After a whole-file text save, the panel SHALL read the file back with strict UTF-8 decoding and compare both the text and the presence of the byte order mark with what it saved. A mismatch SHALL fail the save and keep the draft dirty.

#### Scenario: A save that changes the byte order mark fails its check

- **WHEN** the file read back after a save has the expected text but its byte order mark differs from the draft's
- **THEN** the save fails with an error and the draft stays dirty

### Requirement: Text that is not valid UTF-8 opens in HEX

The file viewer SHALL edit a file as text only when its whole content decodes as UTF-8 with no malformed sequence. A file the server classified as text whose content is not valid UTF-8 SHALL be shown in HEX with its exact bytes, as binary data is, and SHALL NOT be written back from replacement text. This SHALL apply when the file is first opened, when it changes on disk while open, and when the user chooses Reload from disk. Content that does not decode SHALL NOT be reported as a load failure.

#### Scenario: Invalid UTF-8 past the classification sample

- **WHEN** a user opens a file the server classified as text whose first byte that is not valid UTF-8 lies beyond the bytes the server inspected
- **THEN** the panel shows the file in HEX with its exact bytes and no save writes `EF BF BD` in place of the invalid byte

#### Scenario: An open text file is rewritten with invalid UTF-8

- **WHEN** a file open in Text is changed on disk so that it is no longer valid UTF-8 and the panel reloads it
- **THEN** the panel shows the file in HEX and keeps showing HEX while the file stays unchanged

#### Scenario: A read-only tab of a file that is not valid UTF-8

- **WHEN** a user opens a read-only grant tab for a file the server classified as text that is not valid UTF-8
- **THEN** the tab shows the file in read-only HEX rather than a load error
