## ADDED Requirements

### Requirement: Folder questions and the empty folder use shared parts
The question asked before deleting a folder or a worktree SHALL use the shared buttons, with Delete first in filled red and focus starting on Cancel. An empty folder SHALL say its name and what it is, and offer New terminal as a shared primary button. The offer to open a worktree SHALL answer with shared buttons. The Folders column's rows SHALL be unchanged.

#### Scenario: Deleting a folder that holds terminals
- **WHEN** a user chooses to delete a folder with two terminals
- **THEN** a dialog named Delete folder asks what happens to them, with Delete and Cancel, and focus is on Cancel
