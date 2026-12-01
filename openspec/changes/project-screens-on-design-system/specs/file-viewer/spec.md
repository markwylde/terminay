## ADDED Requirements

### Requirement: The file viewer's notices and states are shared parts
A conflict, a failure to load, a failed preview and a file whose authority is unavailable SHALL be shown as the shared banner, with their actions as buttons. Loading SHALL be the shared placeholder. A file with nothing to show in a view SHALL say so with the shared empty state. The choice of how to open a large file SHALL be a named card.

#### Scenario: A conflict
- **WHEN** a file changes on disk while it has unsaved edits
- **THEN** a banner above the views says so and offers Reload from disk and Keep local edits

#### Scenario: A file that cannot be read
- **WHEN** a file fails to load
- **THEN** a banner says what happened and offers Retry

### Requirement: View options are shared menus and filters
More views, the hex columns, the diff layout and the tasks layout, sort and grouping SHALL be shared menus that say their current value. The tasks search SHALL be the shared search and its All, Remaining and Done filter the shared filter strip. The editors, the diff and the hex view themselves SHALL be unchanged.

#### Scenario: Changing the hex columns
- **WHEN** a user opens the Columns menu in the hex view and picks 32
- **THEN** the view shows 32 bytes a row and the menu reads Columns: 32
