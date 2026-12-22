## ADDED Requirements

### Requirement: Unsaved edits are confirmed before close

Closing a file panel that holds edits which are not saved and are not autosaved SHALL first ask whether to save them, discard them or cancel. The question SHALL name the file, start on Cancel, and be asked however the user closes the panel: its tab, the close command, the compact switcher, an agent's close, or the deletion of its folder. A save that fails SHALL bring the panel in front. The panel SHALL close only after a save that leaves nothing unsaved, or after Discard. Cancel, and a save that fails or is followed by newer edits, SHALL keep the panel open with its draft. A panel with nothing unsaved SHALL close without this question.

#### Scenario: Cancel
- **WHEN** a user closes a tab with unsaved Text edits and answers Cancel
- **THEN** the tab stays open with the edits and the file on disk is unchanged

#### Scenario: Save
- **WHEN** a user closes a tab with unsaved edits and answers Save
- **THEN** the file holds the edits and the tab closes

#### Scenario: Discard
- **WHEN** a user closes a tab with unsaved edits and answers Discard
- **THEN** the tab closes and the file on disk is unchanged

#### Scenario: Save fails
- **WHEN** the file changed on disk and the user answers Save
- **THEN** the tab stays open with the edits and offers the conflict choice

#### Scenario: Nothing unsaved
- **WHEN** a user closes a tab with nothing unsaved
- **THEN** it closes without a question

#### Scenario: Large file edits
- **WHEN** a tab holds unsaved ranged edits to a large file and is closed
- **THEN** the same question is asked
