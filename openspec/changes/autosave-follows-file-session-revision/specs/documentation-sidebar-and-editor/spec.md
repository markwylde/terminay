## ADDED Requirements

### Requirement: Autosave follows the file session's revision

A Document editor's autosave SHALL edit and save at the panel's file session's
current draft and disk revisions, as the panel last learned them from the
server, including revisions moved by the panel's explicit save, by resolving a
conflict, by a save from another view of the same panel, or by autosaves made
before the panel was closed. A user-triggered retry SHALL write at those
current revisions, and a successful retry SHALL resume automatic saving.

#### Scenario: Reopening an autosaved document
- **WHEN** a user edits a document so it autosaves, closes its panel, opens it again and edits it
- **THEN** the new edit autosaves to disk, no conflict or failure status is shown, and the document is clean

#### Scenario: Editing after the save shortcut
- **WHEN** a user edits a document in Document view, saves it with the save shortcut, and edits it again
- **THEN** the second edit autosaves to disk with no conflict or failure status

#### Scenario: Editing after a save from Text view
- **WHEN** a user autosaves a document, switches the panel to Text view, edits and saves there, switches back to Document view and edits
- **THEN** the new edit autosaves to disk with no conflict or failure status

#### Scenario: Retry after a failed autosave
- **WHEN** an autosave fails and the user chooses Retry save once the cause is gone
- **THEN** the pending edit saves at the session's current revision and later edits autosave again without another retry

#### Scenario: A draft the panel did not record
- **WHEN** an autosave finds the server file session holding an unsaved draft this panel did not write
- **THEN** the autosave does not write over it, the panel offers Reload from disk or Keep local edits, and either choice lets autosave continue
