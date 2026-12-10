## MODIFIED Requirements

### Requirement: Save dispatch and semantics

Save SHALL be available through the keyboard command. The active file panel SHALL register its current save handler with its project workspace, and menu or keyboard save dispatch SHALL resolve that registry by active panel identity rather than depending on a mutable Dockview parameter snapshot. A successful save SHALL advance the base revision to the saved content and SHALL clear dirty state only when the draft still equals that content; a failed or conflicting save SHALL preserve the draft. File lists workspace creation and management surfaces and SHALL NOT duplicate Save.

#### Scenario: Keyboard save

- **WHEN** a user issues the save keyboard command with a file panel active
- **THEN** dispatch resolves the active panel's registered save handler by panel identity

#### Scenario: Successful save

- **WHEN** a save succeeds and the draft has not changed since the save began
- **THEN** the base revision advances and dirty state is cleared

#### Scenario: Failed or conflicting save

- **WHEN** a save fails or conflicts
- **THEN** the draft is preserved

## ADDED Requirements

### Requirement: Edits made while a save is in flight are kept

Completing a whole-file save SHALL NOT replace the editor's content. Text entered while the save is in flight SHALL remain in the editor and in the draft, and the panel SHALL stay dirty while the draft differs from what was saved. A content read that began before the draft changed SHALL NOT replace the draft; the panel SHALL instead treat the file as changed externally while dirty. A watch event for the panel's own write SHALL NOT be treated as an external change, even while the panel is dirty.

#### Scenario: Typing while a save is in flight

- **WHEN** a user saves and types more before the save completes
- **THEN** the file holds the text as it was when the save began, the editor keeps the newer text, and the panel stays dirty

#### Scenario: Typing back to the saved text

- **WHEN** the user then edits the draft back to exactly the text that was saved
- **THEN** the panel becomes clean without another save

#### Scenario: A read that is overtaken by typing

- **WHEN** the panel reads the file's content and the user types before the read completes
- **THEN** the read is discarded, the typed text stays in the editor, and the panel offers the external-change choice between reloading from disk and keeping local edits

#### Scenario: The panel's own write is observed

- **WHEN** a watch event for the panel's own save arrives while the panel is dirty with newer text
- **THEN** no external-change conflict is raised

#### Scenario: Saving the newer text

- **WHEN** the user then saves again
- **THEN** the newer text is written and the panel becomes clean
