## MODIFIED Requirements

### Requirement: Bundle file import

**Import file…** SHALL read a bundle that the user chooses and validate all of
it before showing anything. A valid bundle SHALL become a read-only column
named after the file. That column SHALL be usable as a source and never as a
target. A bundle SHALL be refused with a reason, and nothing from it shown or
written, when any of these hold:
- it is malformed;
- it has an unknown format or version;
- it is over size;
- it holds an unknown kind or a forbidden field;
- it holds two items with the same key;
- an item breaks its kind's bounds;
- a macro or custom shell profile reference names no item in the bundle.

Each macro title, description, and top-level step string SHALL be at most
16,384 UTF-8 bytes after JSON decoding.

#### Scenario: Round trip

- **WHEN** the user exports three macros from Local and imports the file
- **THEN** a read-only column named after the file shows those three items as **same** as Local

#### Scenario: Invalid bundle

- **WHEN** the user imports a file that holds an item id
- **THEN** the import is refused with that reason and no column is added

#### Scenario: Missing custom shell profile

- **WHEN** the user imports a file whose automation names custom shell profile "Fish" and the file holds no "Fish" item
- **THEN** the import is refused naming "Fish"

#### Scenario: Macro with escaped step text

- **WHEN** the user imports an exported macro with a Type step whose decoded text is within the byte bound and whose serialized JSON is larger due to escaped line breaks
- **THEN** the file column contains the complete Type step text from the export source

#### Scenario: Macro with a long title

- **WHEN** the user imports an exported macro whose title exceeds 200 characters and is within the decoded byte bound
- **THEN** the file column contains the complete macro title from the export source

#### Scenario: Macro string exceeds the byte limit

- **WHEN** an imported macro title, description, or step string exceeds 16,384 UTF-8 bytes after JSON decoding
- **THEN** the import is refused with a reason and no column is added
