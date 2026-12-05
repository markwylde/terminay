## MODIFIED Requirements

### Requirement: Folder questions and the empty folder use shared parts
The question asked before deleting a folder or a worktree SHALL be the shared confirmation, with Delete first in filled red, focus starting on Cancel, and its panels choice a shared choice laid out like every other choice at that width. An empty folder SHALL be a launch page headed with the folder's name, whose card says no terminals are open in it and offers New terminal as a start with its shortcut, saying where a new terminal starts for a linked folder. The offer to open a worktree SHALL answer with shared buttons. The Folders column's rows SHALL be unchanged.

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

#### Scenario: An empty folder in a wide window
- **WHEN** a folder's last terminal is closed in a window 1440px wide
- **THEN** the folder's name, "No terminals are open in this folder." and a New terminal row with its shortcut sit in one column centred in the pane, and New terminal is not a filled button

#### Scenario: A linked folder's empty page
- **WHEN** a linked folder with no terminals is shown
- **THEN** its New terminal row says the worktree path a new terminal starts in

#### Scenario: Starting a terminal from an empty folder
- **WHEN** the user activates New terminal in an empty folder
- **THEN** a terminal opens in that folder and in no other
