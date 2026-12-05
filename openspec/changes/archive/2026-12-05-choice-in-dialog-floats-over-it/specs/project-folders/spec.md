## MODIFIED Requirements

### Requirement: Folder questions and the empty folder use shared parts
The question asked before deleting a folder or a worktree SHALL be the shared confirmation, with Delete first in filled red, focus starting on Cancel, and its panels choice a shared choice laid out like every other choice at that width. An empty folder SHALL say its name and what it is, and offer New terminal as a shared primary button. The offer to open a worktree SHALL answer with shared buttons. The Folders column's rows SHALL be unchanged.

#### Scenario: Deleting a folder that holds terminals
- **WHEN** a user chooses to delete a folder named scratch with two terminals
- **THEN** a dialog named Delete scratch? asks what happens to its 2 panels, with Delete and Cancel, and focus is on Cancel

#### Scenario: The panels choice lines up with the dialog's text
- **WHEN** the delete dialog is open in a window narrower than 600px
- **THEN** the choice's label starts at the same inset as the dialog's title and its band reaches both edges of the sheet
- **AND** from 600px the choice is a box under its label whose text starts in line with the title

#### Scenario: Opening the panels choice keeps the question open
- **WHEN** the user opens the panels choice and picks Close it
- **THEN** its options open over the dialog, joined to the choice's box, and the dialog keeps its size and position while they are open
- **AND** once Close it is picked the options close, the delete dialog is still open with Close it selected, and nothing has been deleted
