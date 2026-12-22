## MODIFIED Requirements

### Requirement: Deleting a folder that still holds panels

When a user deletes the worktree of a linked folder, or deletes a plain folder that still holds panels, Terminay SHALL show exactly one dialog before anything is deleted, with a **Cancel** button and a **Delete** button. When the folder holds panels, the dialog SHALL offer one switch, **Close all <n> terminals too** (**Close its terminal too** for one), off when the dialog opens. Left off, the panels move to General; turned on, they close. For a worktree, the dialog SHALL name the worktree and its path and SHALL state the worktree removal warning. When the switch is on and any of the folder's terminals has a non-shell foreground process, the dialog SHALL state how many, and that closing stops them. Cancel, Escape, and a click outside the dialog SHALL leave the folder, its panels, and its worktree unchanged.

After the user chooses Delete, Terminay SHALL ask nothing further, except about unsaved file edits. With the switch off, Terminay SHALL move every panel to General with its terminals still running. With it on, Terminay SHALL close every panel without close-protection prompts, saving any autosaving file panel first. The folder, and for a linked folder its worktree, SHALL be deleted only after the chosen outcome has been committed for every panel the dialog covered. If any panel cannot be moved or closed, or a panel the dialog did not cover is in the folder, nothing SHALL be deleted and Terminay SHALL report why as an error rather than as another question.

#### Scenario: Moving the terminals

- **WHEN** a user deletes a plain folder holding two running terminals, leaves Close all 2 terminals too off, and chooses Delete
- **THEN** both terminals are in General, still running, and the folder is gone
- **AND** no other prompt was shown

#### Scenario: Closing the terminals

- **WHEN** a user deletes a worktree whose folder holds two idle terminals, turns on Close all 2 terminals too, and chooses Delete
- **THEN** both terminals are closed, the worktree is removed, and the folder is gone
- **AND** no other prompt was shown

#### Scenario: Closing a busy terminal

- **WHEN** a user deletes a worktree whose folder holds a terminal with a non-shell foreground process and turns on Close its terminal too
- **THEN** the dialog states that one terminal has a running process that closing will stop
- **AND** after Delete the terminal is closed and the worktree removed without a further prompt

#### Scenario: Worktree with no panels

- **WHEN** a user deletes a worktree whose folder holds no panels
- **THEN** one dialog with the removal warning, Cancel, and Delete is shown, without the switch

#### Scenario: A panel arrives during the delete

- **WHEN** a panel the dialog did not cover is in the folder once the chosen outcome has been applied
- **THEN** neither the folder nor the worktree is deleted, that panel is left as it is, and an error says why

#### Scenario: Cancel

- **WHEN** the user cancels the dialog
- **THEN** the folder, its panels, and its worktree are unchanged

### Requirement: Folder questions and the empty folder use shared parts
The question asked before deleting a folder or a worktree SHALL be the shared confirmation, with Delete first in filled red, focus starting on Cancel, and its Close terminals too switch a shared switch row whose words start in line with the dialog's title. An empty folder SHALL be a launch page headed with the folder's name, whose card says no terminals are open in it and offers New terminal as a start with its shortcut, saying where a new terminal starts for a linked folder. The offer to open a worktree SHALL answer with shared buttons. The Folders column's rows SHALL be unchanged.

#### Scenario: Deleting a folder that holds terminals
- **WHEN** a user chooses to delete a folder named scratch with two terminals
- **THEN** a dialog named Delete scratch? offers Close all 2 terminals too, off, with Delete and Cancel, and focus is on Cancel

#### Scenario: The panels choice lines up with the dialog's text
- **WHEN** the delete dialog is open at a phone's width or a desktop's
- **THEN** the switch's words start at the same inset as the dialog's title

#### Scenario: Opening the panels choice keeps the question open
- **WHEN** the user turns on Close its terminal too
- **THEN** the switch is on, the delete dialog is still open in the same place, and nothing has been deleted

#### Scenario: An empty folder in a wide window
- **WHEN** a folder's last terminal is closed in a window 1440px wide
- **THEN** the folder's name, "No terminals are open in this folder." and a New terminal row with its shortcut sit in one column as wide as the pane, and New terminal is not a filled button

#### Scenario: A linked folder's empty page
- **WHEN** a linked folder with no terminals is shown
- **THEN** its New terminal row says the worktree path a new terminal starts in

#### Scenario: Starting a terminal from an empty folder
- **WHEN** the user activates New terminal in an empty folder
- **THEN** a terminal opens in that folder and in no other

### Requirement: The delete question says each thing once
The delete question's title SHALL be "Delete <name>?", naming the folder. A worktree's path and its removal warning SHALL be stated once each, the warning as one short sentence. The switch's label SHALL state how many terminals close, and the dialog SHALL NOT ask about them again in a sentence. Words under the switch SHALL appear only while it is on, to say that closing stops running terminals or that Terminay could not check whether they are busy.

#### Scenario: Deleting a worktree says what is lost once
- **WHEN** a user chooses Delete worktree for a linked folder alpha that holds one terminal
- **THEN** the dialog is named Delete alpha?, shows the worktree's path and one sentence saying the folder, with any uncommitted, untracked and unmerged changes, is permanently deleted
- **AND** the switch is labelled Close its terminal too, is off, and has no words under it

#### Scenario: Deleting a worktree whose folder is already gone
- **WHEN** a user chooses Delete worktree for a linked folder whose working tree is missing
- **THEN** the dialog says its working tree is already gone and nothing on disk is deleted

#### Scenario: Closing busy terminals is still warned about
- **WHEN** the user turns on Close its terminal too and the folder's terminal has a non-shell foreground process
- **THEN** words under the switch say that 1 terminal has a process running and closing stops it
