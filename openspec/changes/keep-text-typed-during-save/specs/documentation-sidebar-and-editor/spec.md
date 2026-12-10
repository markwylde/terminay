## MODIFIED Requirements

### Requirement: Save serialization

A slow save SHALL serialize later editor revisions and SHALL save the newest pending revision next. An older completion SHALL NOT mark newer unsaved content saved, and SHALL NOT replace the editor's content with the content it saved.

#### Scenario: Editing during a slow save
- **WHEN** a user edits while a save is in flight
- **THEN** the newest pending revision is saved next and the older completion does not mark it saved

#### Scenario: Text typed during an autosave stays in the editor
- **WHEN** an autosave completes after the user has typed more
- **THEN** the editor keeps the newer text, the document stays unsaved, and the newer text is saved by the next autosave

### Requirement: Autosave status reporting

Routine autosave state SHALL be reported by the shared bottom status bar, and the rich editor SHALL NOT add a second `Saving`, `Saved`, or `Unsaved changes` row above its toolbar. Contextual notices SHALL remain available for conflicts, failures, preview diagnostics, and cancellable work. A successful save SHALL advance the base revision and SHALL clear dirty state only when the document still equals the content it saved.

#### Scenario: Routine save
- **WHEN** an autosave succeeds and nothing was typed while it was in flight
- **THEN** the shared bottom status bar reports it, the base revision advances, dirty state clears, and no duplicate status row appears above the toolbar

#### Scenario: Conflict or failure
- **WHEN** a save conflicts or fails
- **THEN** a contextual notice is presented
