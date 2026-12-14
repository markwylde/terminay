## MODIFIED Requirements

### Requirement: Reading a document never rewrites it

The rich text surface may respell a document in memory for display, on parsing it and afterwards. The Documentation panel SHALL NOT treat any report of the document as an edit until the user makes an editing gesture in the editor. Opening, reading, changing views of, and closing a document without an edit SHALL leave its bytes on disk unchanged and SHALL NOT put it into an unsaved state. A document reloaded from disk SHALL be unedited until the next editing gesture.

#### Scenario: Opening a hand-wrapped document
- **WHEN** a user opens a document whose paragraphs are wrapped over several source lines and does not type
- **THEN** the file on disk is unchanged after the autosave delay has passed
- **AND** the document is not reported as having unsaved changes

#### Scenario: Opening a document the editor respells after parsing it
- **WHEN** a user opens, from the file explorer or the Documentation pane, a document containing a URL in an inline code span, `*` list markers, a table, frontmatter, or a fenced code block, and does not edit it
- **THEN** the file on disk is unchanged after the autosave delay has passed, even when the editor respells or transforms the document in memory after parsing it
- **AND** the document is not reported as having unsaved changes

#### Scenario: Leaving the Document view without editing
- **WHEN** a user opens a document, switches the file panel to Text and back to Document, and does not edit it
- **THEN** the file on disk is unchanged

#### Scenario: Gestures that are not edits
- **WHEN** a user clicks into the document's text, moves the caret, scrolls, selects, copies, searches, tabs between controls, zooms, uses the save or close shortcut, or switches between rich text, source, and diff by pointer or keyboard, and does not otherwise edit
- **THEN** no report the editor makes is saved

#### Scenario: Editing gestures
- **WHEN** the first thing a user does in a freshly opened document is type, delete, paste, cut, drop content, use an editing shortcut such as bold or undo, press an editing toolbar button, choose an option in an editing menu or dialog, resize an image, or toggle a task checkbox
- **THEN** the change is saved by autosave, even if it is the only change the editor reports

#### Scenario: Reload from disk without editing
- **WHEN** a document that has not been edited since it was loaded is reloaded from disk after it changed there, and the user does not edit it
- **THEN** the editor's respelling of the reloaded document is not saved

#### Scenario: Closing without typing
- **WHEN** a user opens a document and closes it without typing
- **THEN** no save is performed and the file on disk is unchanged

### Requirement: Saving writes the document as the rich text surface holds it

When a user edits a document, the save SHALL write the whole document as the rich text surface holds it, including every respelling the surface made since the document was opened: a paragraph wrapped over several source lines is one paragraph on one line, and list markers, table padding, and recognized links are written in the surface's own spelling. The words of the prose SHALL be unchanged.

#### Scenario: Editing a hand-wrapped document
- **WHEN** a user types into a document whose paragraphs are wrapped over several source lines
- **THEN** the saved file holds each of those paragraphs on a single line with the same words

#### Scenario: The first edit accepts the respelling
- **WHEN** a user makes the first edit to a document the editor respelled on opening
- **THEN** autosave writes the whole document as the editor holds it, with the edit and the respelling

#### Scenario: Structure is not reflowed
- **WHEN** such a document is saved
- **THEN** its headings, lists, tables, code blocks, and blank-line paragraph boundaries are still present and separate
