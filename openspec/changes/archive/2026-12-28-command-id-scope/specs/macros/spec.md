## MODIFIED Requirements

### Requirement: Server-owned revisioned macro persistence

Macros SHALL be server-owned, revisioned state loaded, normalized, saved, reset, and executed through the application protocol. Normalization SHALL preserve explicit field definitions, normalize values by type, migrate template-only macros into step-based macros, and derive compatibility fields from the step list. The macro repository SHALL own normalized revisioned definitions and explicit reset, upsert, and remove commands. The repository SHALL apply macro commands one at a time, each against the revision the command before it produced, so that a command reported as successful is never silently overwritten by one that overlapped it. A command SHALL wait until the library is loaded and any write made by loading it has finished.

#### Scenario: Saving a macro

- **WHEN** a client saves a macro through the application protocol
- **THEN** the server normalizes and stores it as a new revision

#### Scenario: Two clients save at the same time

- **WHEN** two saves that expect the same revision overlap
- **THEN** one is stored as the next revision and the other is refused as a revision conflict that reports the new revision

#### Scenario: Overlapping saves without an expected revision

- **WHEN** two saves that name no expected revision overlap
- **THEN** both macros are stored, each as its own revision

#### Scenario: A command repeated while the first is still being written

- **WHEN** a live connection retries the same macro mutation with its retained command ID before the first has finished
- **THEN** it is applied once and both report the same result

#### Scenario: A save while the library is being loaded

- **WHEN** a save arrives while loading is still writing the normalized library
- **THEN** the save is applied after that write and both are kept

#### Scenario: Loading fails

- **WHEN** reading the library, or writing its normalized form, fails
- **THEN** nothing is treated as loaded and the next read tries again

#### Scenario: A save that cannot be written

- **WHEN** writing a save to storage fails
- **THEN** that save is refused, the revision is unchanged and later saves are still applied

#### Scenario: Template-only macro

- **WHEN** a stored macro carries only a template rather than steps
- **THEN** normalization produces an equivalent step-based macro

#### Scenario: Resetting macros

- **WHEN** a client issues the reset command
- **THEN** the repository restores its default macro definitions
