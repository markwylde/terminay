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
- **THEN** its options open inside the dialog under the choice, with no second menu or sheet over the dialog
- **AND** once Close it is picked the options close, the delete dialog is still open with Close it selected, and nothing has been deleted

## ADDED Requirements

### Requirement: The delete question says each thing once
The delete question's title SHALL be "Delete <name>?", naming the folder. A worktree's path and its removal warning SHALL be stated once each, the warning as one short sentence. The panels choice's label SHALL state how many panels there are, and the dialog SHALL NOT ask about them again in a sentence. Help under the choice SHALL appear only when Close is selected, to say that closing stops running terminals or that Terminay could not check whether they are busy.

#### Scenario: Deleting a worktree says what is lost once
- **WHEN** a user chooses Delete worktree for a linked folder alpha that holds one terminal
- **THEN** the dialog is named Delete alpha?, shows the worktree's path and one sentence saying the folder, with any uncommitted, untracked and unmerged changes, is permanently deleted
- **AND** the panels choice is labelled Its panel, shows Move to General, and has no help under it

#### Scenario: Deleting a worktree whose folder is already gone
- **WHEN** a user chooses Delete worktree for a linked folder whose working tree is missing
- **THEN** the dialog says its working tree is already gone and nothing on disk is deleted

#### Scenario: Closing busy terminals is still warned about
- **WHEN** the user selects Close it and the folder's terminal has a non-shell foreground process
- **THEN** help under the choice says that 1 terminal has a process running and closing stops it
