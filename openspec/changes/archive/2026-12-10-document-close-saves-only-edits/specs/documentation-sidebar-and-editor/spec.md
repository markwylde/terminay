## ADDED Requirements

### Requirement: Document view saves only loaded content

A file panel's Document view SHALL NOT present an editable surface or save, by autosave, close, or the save shortcut, until the panel's content has loaded from disk. Close and the save shortcut SHALL wait until every pending edit, including one made while an earlier save was in flight, is on disk, and SHALL write the whole draft only when the panel still has unsaved edits; with none, they SHALL write nothing.

#### Scenario: Closing before the content loads
- **WHEN** a user closes a file panel in the Document view before its content has arrived
- **THEN** the panel closes and the file on disk is unchanged

#### Scenario: Closing after the content read failed
- **WHEN** a Document view's content read fails and the user closes the panel
- **THEN** the panel closes and the file on disk is unchanged

#### Scenario: Save shortcut before the content loads
- **WHEN** a user presses the save shortcut in a Document view whose content has not loaded
- **THEN** nothing is written to the file

#### Scenario: Closing with an edit made during a save
- **WHEN** a user types while an autosave is in flight and then closes the panel
- **THEN** the close waits until the later edit is on disk before the panel closes

#### Scenario: Closing after switching in with unsaved edits
- **WHEN** a user edits a Markdown file in Text, switches to the Document view without saving, and closes the panel
- **THEN** the edits are saved before the panel closes
