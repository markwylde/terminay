# project-folders Specification

## Purpose
Specify the Folders tree: how a project's terminals and panels are grouped into folders and worked with from their rows.

## Requirements

### Requirement: Renaming a terminal from its row
Double-clicking a terminal's row in the Folders tree SHALL replace the row's title with a text input that holds the terminal's current title, focused with the whole title selected. Pressing Enter, or moving focus out of the input, SHALL save the trimmed text as the terminal's title and restore the row. Pressing Escape SHALL restore the row without changing the title. Text that is blank after trimming, or equal to the current title, SHALL change nothing. A saved title SHALL be the terminal's title on its tab, on its row, and on every client of the server that owns the terminal. While a row is being renamed, pointer and keyboard input inside the input SHALL edit the text only: it SHALL NOT select another terminal, open the row's menu, or start a drag. Pressing Enter or Escape SHALL return focus to that terminal. A card that only lists terminals, and offers no menu for them, SHALL NOT offer renaming.

#### Scenario: Starting a rename
- **WHEN** a user double-clicks the row of a terminal titled `Terminal 1`
- **THEN** the row shows a focused text input holding `Terminal 1` with all of it selected

#### Scenario: Saving with Enter
- **WHEN** a user types `api server` into a row's rename input and presses Enter
- **THEN** the row and the terminal's tab both read `api server`, the input is gone, and the terminal has focus

#### Scenario: Saving by leaving the input
- **WHEN** a user types `logs` into a row's rename input and clicks elsewhere
- **THEN** the terminal's title is `logs` and the input is gone

#### Scenario: Cancelling
- **WHEN** a user types into a row's rename input and presses Escape
- **THEN** the row shows the title it had before and the terminal's title is unchanged

#### Scenario: A blank name
- **WHEN** a user clears a row's rename input and presses Enter
- **THEN** the terminal keeps its title

#### Scenario: Another client
- **WHEN** a terminal is renamed from its row on one client
- **THEN** a second client of the same server shows the new title on that terminal's row and tab

#### Scenario: Selecting text in the input
- **WHEN** a user drags across the text of a row's rename input
- **THEN** the text is selected and the row is not dragged

### Requirement: Folders within a project

A project SHALL be composed of an ordered list of folders, and every panel of the project SHALL belong to exactly one of them. A folder SHALL have a stable server-issued id, a name, a kind, an ordered list of panels, and its own panel layout. The kinds SHALL be **General**, **plain**, and **linked**. A folder SHALL NOT be an identity or authorization boundary: a terminal's authority SHALL be its server, project, and session, whichever folder holds it.

#### Scenario: Every panel has a folder

- **WHEN** a project with terminal, file, and folder panels is published to a client
- **THEN** each panel names exactly one folder of that project, and each folder lists its panels in order

#### Scenario: A folder does not change authority

- **WHEN** a terminal moves from one folder to another in the same project
- **THEN** its session id, its project, its capabilities, and its attachments are unchanged

### Requirement: The General folder

Every project SHALL have exactly one General folder, created with the project. General SHALL NOT be renamed or deleted. General SHALL take any place in the folder order, as any other folder does. A panel created without a folder SHALL land in General, wherever General is in the order. In a project whose root is a Git checkout, General SHALL represent that checkout.

#### Scenario: New project

- **WHEN** a project is created
- **THEN** it has one folder, General; while the project awaits a start choice it holds no panels, and after the choice it holds the project’s first terminal

#### Scenario: General cannot be removed

- **WHEN** a client requests that General be renamed or deleted
- **THEN** the server refuses the command and General is unchanged

#### Scenario: General moved down the order

- **WHEN** a client requests a folder order that places General after another folder of the project
- **THEN** the server commits that order and every device showing the project lists General in its new place

#### Scenario: A panel with no folder after General has moved

- **WHEN** General is last in a project's folder order and a panel is created in that project without naming a folder
- **THEN** the panel lands in General

### Requirement: A folder holds its own panel layout

Each folder SHALL hold its own panel layout: its tab groups, splits, and panel order. Selecting a folder SHALL present that folder's layout in the project's panel area, and SHALL NOT change the layout of any other folder. Terminals in folders that are not selected SHALL keep running, keep receiving output, and keep their scrollback, exactly as terminals in a background project do.

#### Scenario: Switching folders

- **WHEN** a user arranges two terminals side by side in one folder, selects another folder, and returns
- **THEN** the first folder presents the same two terminals side by side

#### Scenario: Output continues in an unselected folder

- **WHEN** a terminal in an unselected folder runs a long-lived command
- **THEN** it keeps running, and its output is present when its folder is selected again

### Requirement: The Folders tree

A project SHALL present a Folders tree in a column to the left of its panel area. The tree SHALL list the project's folders in order, each as a block that spans the full width of the column, with no side margin and no rounded corners. Consecutive blocks SHALL be separated by a narrow gutter drawn in the column's background, so that each folder reads as one group.

A block SHALL hold, in this order: a header band; that folder's panel rows; then a New terminal row. The header band SHALL be drawn in a lighter tone than the folder's rows and SHALL hold its title line, then a branch line when the folder is General and has a checkout to name, then a facts line when the folder has facts to show. The title line SHALL begin with the folder's collapse control and SHALL hold no other control before the folder's name. The title line of General and of a plain folder SHALL then hold the folder icon and the folder's name. The title line of a linked folder SHALL then hold the branch icon, the folder's label, and its unmerged mark when it has one, and a linked folder's block SHALL have no branch line. While a pull or a deletion of the folder's worktree is in progress, that folder's activity icon SHALL stand in the place of its folder icon or branch icon, at the same size. Showing, changing, or removing the activity icon SHALL NOT add, remove, or resize any line of the header band; the branch line and facts line follow the checkout's state as they do at any other time. The name or label SHALL be drawn in small uppercase semibold type, in the style of the right sidebar's pane titles, while its accessible name and tooltip keep the text's own case. The title line SHALL end with a pill counting the panels the folder holds, then the folder's menu button.

The branch line and the facts line SHALL start at the leading edge of the header band's content, under the collapse control, with no further indent. Each panel row SHALL be set in so that its status indicator, or the icon that stands in its place, sits under the collapse control.

Every line and row SHALL be a single unwrapped line, and a name, label, branch, or title too long for the column SHALL be truncated with an ellipsis. The folder that holds the focused panel SHALL be exposed as selected, and the focused panel's row SHALL be highlighted as active. A terminal's row SHALL offer the same context menu as that terminal's tab, acting on that terminal, whichever folder is selected. The selected folder's header band SHALL be tinted with the project colour, and its block SHALL NOT be outlined or striped. The tree SHALL offer New folder. The column's header SHALL use the project chrome so the colour band continues across the tree, the panel tab strip, and the sidebar.

#### Scenario: Reading the tree

- **WHEN** a project has General with one terminal and a linked folder with two
- **THEN** the tree shows a block for General with its header band, its terminal, and a New terminal row, then a gutter, then a block for the linked folder with its header band, its two terminals, and a New terminal row

#### Scenario: Blocks span the column

- **WHEN** the tree shows two folders
- **THEN** each folder's block reaches both edges of the column, has square corners, and is separated from the next by a gutter in the column's background

#### Scenario: Lines of a linked folder's block

- **WHEN** a linked folder's worktree is on `feat/reorder-rows` and is dirty with no pull request
- **THEN** its header band shows one title line holding the collapse control, the branch icon, `FEAT/REORDER-ROWS`, a panel count, and the menu button, then its facts line, with no folder icon and no second line naming the branch
- **AND** the label's accessible name is `feat/reorder-rows`

#### Scenario: Lines of General's block

- **WHEN** the project root checkout is on `main`
- **THEN** General's header band shows a title line holding the collapse control, the folder icon, `GENERAL`, a panel count, and the menu button, then a branch line showing `main`

#### Scenario: Panel count

- **WHEN** a folder holds two terminals and one open file
- **THEN** its title line's count pill shows `3`

#### Scenario: Lines start under the chevron

- **WHEN** a linked folder shows a facts line and holds a terminal
- **THEN** the facts line's first chip starts at the same horizontal position as the collapse control, and the terminal's status indicator sits under the collapse control

#### Scenario: Selecting a terminal

- **WHEN** a user selects a terminal row in another folder
- **THEN** that folder becomes the selected folder, its layout is presented, that terminal is focused, and its row is the one highlighted

#### Scenario: A terminal row's menu

- **WHEN** a user opens the context menu on a terminal's row
- **THEN** it offers what the context menu of that terminal's tab offers, and choosing Close closes that terminal

#### Scenario: A terminal row's menu in another folder

- **WHEN** a user opens the context menu on the row of a terminal in a folder that is not the selected one
- **THEN** the menu is that terminal's, and acts on it

#### Scenario: Selecting a folder

- **WHEN** a user selects a folder by its title, branch, or facts line, outside any control on them
- **THEN** that folder's layout is presented with the panel that was last active in it focused

#### Scenario: The selected folder

- **WHEN** the focused terminal is in a folder
- **THEN** that terminal's row is highlighted, that folder's header band is tinted, and no other header band is tinted

#### Scenario: Selected folder with no panels

- **WHEN** a user selects a folder that holds no panels
- **THEN** that folder's header band is tinted and no row in the tree is highlighted

#### Scenario: Empty folder

- **WHEN** a folder holds no panels
- **THEN** its block shows its header band followed directly by the New terminal row, with no placeholder text

#### Scenario: Long titles

- **WHEN** a terminal title, a branch name, or a linked folder's label is longer than the tree is wide
- **THEN** the line stays one line and the text is truncated with an ellipsis

#### Scenario: Git activity moves nothing

- **WHEN** General shows a title line and a branch line and no facts line, and a pull of its worktree that changes none of its facts starts and then settles
- **THEN** General's header band keeps the same height throughout, and every row and folder beneath it stays where it was

#### Scenario: Facts that change during the activity

- **WHEN** a pull of a linked folder's worktree is in progress and the folder's facts change, for example its change size chip goes away
- **THEN** its facts line follows the new facts as it would without the pull, and the pull icon stays in the place of its branch icon

### Requirement: The selected folder is a device choice

Which folder is selected in a project SHALL be local to each device, like the active panel. It SHALL NOT be sent to the server and SHALL NOT affect another device viewing the same project. A device with no remembered choice for a project SHALL select General.

#### Scenario: Two devices

- **WHEN** two devices show the same project and one selects a different folder
- **THEN** the other device keeps its own selected folder

#### Scenario: First visit

- **WHEN** a device opens a project it has no remembered folder for
- **THEN** General is selected

### Requirement: Plain folders

A user SHALL be able to create a plain folder with a name, rename it, move it to any place in the folder order, and delete it. Deleting an empty plain folder SHALL remove it at once. The server SHALL refuse a name a user gives a folder when another folder of the project already has it, comparing without regard to letter case. A linked folder SHALL take its worktree directory's name whatever else has that name.

#### Scenario: Creating a folder

- **WHEN** a user chooses New folder and names it
- **THEN** an empty plain folder with that name is added to the end of the project's folders on every connected device

#### Scenario: A name already in use

- **WHEN** a user names a new folder General, or renames a folder to the name of another folder of the project
- **THEN** the server refuses, no folder is created or renamed, and the user is told the name is taken

#### Scenario: Deleting an empty folder

- **WHEN** a user deletes a plain folder that holds no panels
- **THEN** the folder is gone and nothing is asked

### Requirement: Deleting a folder that still holds panels

When a user deletes the worktree of a linked folder, or deletes a plain folder that still holds panels, Terminay SHALL show exactly one dialog before anything is deleted, with a **Cancel** button and a **Delete** button. When the folder holds panels, the dialog SHALL offer a choice of what happens to them, **Move to General** or **Close them**, with Move to General selected when the dialog opens. For a worktree, the dialog SHALL name the worktree and its path and SHALL state the worktree removal warning. When Close them is selected and any of the folder's terminals has a non-shell foreground process, the dialog SHALL state how many, and that closing stops them. Cancel, Escape, and a click outside the dialog SHALL leave the folder, its panels, and its worktree unchanged.

After the user chooses Delete, Terminay SHALL ask nothing further, except about unsaved file edits. Move to General SHALL move every panel to General with its terminals still running. Close them SHALL close every panel without close-protection prompts, saving any autosaving file panel first. The folder, and for a linked folder its worktree, SHALL be deleted only after the chosen outcome has been committed for every panel the dialog covered. If any panel cannot be moved or closed, or a panel the dialog did not cover is in the folder, nothing SHALL be deleted and Terminay SHALL report why as an error rather than as another question.

#### Scenario: Moving the terminals

- **WHEN** a user deletes a plain folder holding two running terminals, keeps Move to General selected, and chooses Delete
- **THEN** both terminals are in General, still running, and the folder is gone
- **AND** no other prompt was shown

#### Scenario: Closing the terminals

- **WHEN** a user deletes a worktree whose folder holds two idle terminals, selects Close them, and chooses Delete
- **THEN** both terminals are closed, the worktree is removed, and the folder is gone
- **AND** no other prompt was shown

#### Scenario: Closing a busy terminal

- **WHEN** a user deletes a worktree whose folder holds a terminal with a non-shell foreground process and selects Close them
- **THEN** the dialog states that one terminal has a running process that closing will stop
- **AND** after Delete the terminal is closed and the worktree removed without a further prompt

#### Scenario: Worktree with no panels

- **WHEN** a user deletes a worktree whose folder holds no panels
- **THEN** one dialog with the removal warning, Cancel, and Delete is shown, without a choice about panels

#### Scenario: A panel arrives during the delete

- **WHEN** a panel the dialog did not cover is in the folder once the chosen outcome has been applied
- **THEN** neither the folder nor the worktree is deleted, that panel is left as it is, and an error says why

#### Scenario: Cancel

- **WHEN** the user cancels the dialog
- **THEN** the folder, its panels, and its worktree are unchanged

### Requirement: Unsaved files are settled before a folder delete

When a file panel that deleting a folder is about to close holds unsaved edits, Terminay SHALL ask once, after the delete dialog and before any panel is moved or closed, whether to save them, discard them or cancel. Cancel, or a save that fails, SHALL leave the folder, its panels, and its worktree unchanged.

#### Scenario: Cancel at the unsaved question

- **WHEN** a user deletes a folder holding a file with unsaved edits, chooses Delete, and then answers Cancel
- **THEN** the folder, its panels and the file on disk are unchanged, and no error is shown

### Requirement: The terminal in front follows its deleted folder

When the folder a device is showing is deleted, the terminal that was in front of it SHALL be in front of the folder it was moved to, which SHALL become the device's selected folder. When its project is on screen, that terminal SHALL take keyboard focus unless focus is in another input. No other moved panel SHALL become the tab in front, and a device showing another folder SHALL keep its view.

#### Scenario: Deleting the worktree on screen

- **WHEN** a device shows a linked folder holding two terminals, the first in front with keyboard focus, and the user deletes the worktree leaving Close its terminals too off
- **THEN** General is selected, the first terminal is the tab in front with keyboard focus, and keys typed go to it
- **AND** neither the second terminal nor General's own terminal is in front

#### Scenario: Worktree on screen removed outside Terminay

- **WHEN** a device shows a linked folder whose only terminal is in front with keyboard focus, and the worktree is removed from a shell with `git worktree remove`
- **THEN** General is selected and the moved terminal is the tab in front with keyboard focus

#### Scenario: Deleting the plain folder on screen

- **WHEN** a device shows a plain folder whose terminal is in front, and the user deletes the folder leaving Close its terminal too off
- **THEN** General is selected and that terminal is the tab in front with keyboard focus

#### Scenario: A file tab was in front

- **WHEN** the folder on screen is deleted while a file tab, not a terminal, was in front of it
- **THEN** no moved terminal becomes the tab in front

#### Scenario: Deleted folder in a project not on screen

- **WHEN** the folder a device last showed in a project that is not on screen is deleted
- **THEN** that project's selected folder and tab in front follow the terminal that was in front, and the device's keyboard focus and the project on screen do not change

#### Scenario: Another folder on screen

- **WHEN** a device shows General and a worktree whose folder holds a terminal is deleted
- **THEN** the device keeps General's tab in front, and the moved terminal is added behind it

### Requirement: A folder with no panels shows a placeholder

When the selected folder holds no panels, the project's panel area SHALL show a placeholder in place of a layout. The placeholder SHALL name the folder, state that it has no terminals open, and offer New terminal, which SHALL create a terminal in that folder. For a linked folder it SHALL also name the worktree the terminal will start in. The project SHALL stay open, and the Folders tree and the project sidebar SHALL remain available.

#### Scenario: Selecting an empty linked folder

- **WHEN** a user selects a linked folder that holds no panels
- **THEN** the panel area shows a placeholder naming the folder and its worktree, with a New terminal action

#### Scenario: Opening a terminal from the placeholder

- **WHEN** a user chooses New terminal on the placeholder
- **THEN** a terminal is created in that folder and its layout replaces the placeholder

#### Scenario: Closing the last terminal in a folder

- **WHEN** a user closes the only panel in the selected folder
- **THEN** the folder stays selected and shows the placeholder

### Requirement: Moving a panel between folders

A user SHALL be able to move a panel to another folder of the same project, by dragging its tab or its tree row onto a folder row or by choosing the folder from the panel's menu. The move SHALL be committed by the server and presented only once committed. A moved terminal SHALL keep its session id, scrollback, title, colour, emoji, note, and recording state, its process SHALL keep running, and no credential or attachment SHALL be revoked. On the device that requested the move, the target folder SHALL become selected and the moved panel focused.

#### Scenario: Dragging a terminal onto a folder

- **WHEN** a user drags a terminal's tree row onto another folder's row
- **THEN** the terminal is presented in that folder on every device, with the same session id and scrollback

#### Scenario: The source folder keeps its layout

- **WHEN** a terminal is moved out of a folder that holds other panels
- **THEN** the remaining panels keep their arrangement

#### Scenario: Move refused

- **WHEN** the server refuses a folder move
- **THEN** the panel stays in its folder, running, and the reason is shown

### Requirement: Every worktree has a folder

In a project whose root is inside a Git repository, every worktree of that repository other than the checkout at the project root SHALL have exactly one linked folder, however the worktree was created. The server SHALL create the folder when it first observes the worktree. A linked folder SHALL be reorderable independently of its worktree. It SHALL have no name of its own for a user to change: it is named by its label, which follows its worktree. It SHALL NOT be deletable on its own: the only way to remove a linked folder SHALL be to delete its worktree, which removes the worktree from disk. When a worktree is renamed or moved through Terminay, its folder SHALL stay linked to it. When a worktree disappears without Terminay having been asked to delete it, the server SHALL move its folder's panels to General, keeping every terminal running, and remove the folder.

#### Scenario: A worktree made outside Terminay

- **WHEN** a worktree is added to the project's repository from a shell outside Terminay
- **THEN** a linked folder for that worktree appears in the tree with no terminals, named by its label

#### Scenario: Existing worktrees

- **WHEN** a project is opened on a repository that already has three other worktrees
- **THEN** the tree shows General and three linked folders

#### Scenario: Deleting a linked folder

- **WHEN** a client requests that a linked folder be deleted while its worktree exists
- **THEN** the server refuses the command, and the folder's menu offers Delete worktree and no Delete folder

#### Scenario: Worktree removed outside Terminay

- **WHEN** a worktree whose folder holds a running terminal is removed from a shell with `git worktree remove`
- **THEN** the terminal is in General, still running, and the linked folder is gone

#### Scenario: Worktree renamed through Terminay while the server is reading its worktrees

- **WHEN** a detached-HEAD worktree whose folder holds a running terminal is renamed through Terminay while the server is already reading the project's worktree listing
- **THEN** the same folder is linked to the worktree's new path with the terminal still in it, the terminal is not moved to General, and no folder exists for the old path

#### Scenario: A worktree added while Terminay moves another

- **WHEN** a worktree is added from a shell while Terminay is renaming another worktree of the same project
- **THEN** once the rename has finished, the added worktree has its linked folder

#### Scenario: Worktree moved outside Terminay

- **WHEN** a worktree whose folder holds a running terminal is moved from a shell with `git worktree move`
- **THEN** the same folder is linked to the worktree's new path with the terminal still in it

#### Scenario: Worktree directory deleted

- **WHEN** the directory of a worktree is deleted while Git still registers the worktree
- **THEN** its folder remains with its terminals, is marked missing, its Files and Changes panes say the directory is missing without reporting an error, and Delete worktree removes Git's record

### Requirement: Linked folder presentation

A linked folder SHALL be named by its label. The label SHALL be the branch of its worktree. When the worktree has no branch, as on a detached HEAD, or its branch is not known, the label SHALL be the name of the worktree's directory. When the worktree's branch is also the branch of another checkout of the same repository, the project root checkout included, the label SHALL be the branch followed by the name of the worktree's directory, the directory name drawn in a muted colour. The label SHALL follow the worktree: when the worktree changes branch, the card shows the new branch without the folder moving or losing its terminals. Wherever the workspace names a folder outside the tree, including the compact switcher, a menu that moves a terminal to a folder, the Files pane heading, and the accessible names of a card's controls, a linked folder SHALL be named by its label.

A linked folder's title line is its checkout line. General SHALL show the branch of the project root checkout on a branch line beneath its title, and that branch line is its checkout line. A plain folder SHALL show neither a branch line nor a facts line.

A checkout is dirty when it holds work that exists only on this machine: uncommitted or untracked changes, or unpushed commits. A checkout is unmerged when it holds commits whose effect the default branch does not have, whether or not they are pushed. The two are independent. On the checkout line, the branch or label of a dirty checkout SHALL be drawn in the accent colour; that of any other checkout SHALL be drawn in the ordinary text colour. The branch or label of an unmerged checkout SHALL be followed on its checkout line by an upward arrow and the number of commits the default branch lacks, or the arrow alone when that number is not measured. The arrow and number SHALL keep a muted colour whether or not the checkout is dirty, SHALL NOT be truncated when the branch or label is, and SHALL give their meaning as an accessible name and a tooltip. A checkout that is not unmerged SHALL show no arrow.

The facts line SHALL show, in this order and each as its own chip: the size of the checkout's unpushed work when it is dirty, as lines added and lines removed, or the word `changed` when the size is not measured; the word `missing` when a linked folder's worktree is not on disk; nothing for a checkout that is not dirty; the pull request published for a linked folder's worktree, as `PR #` and its number, followed by its state when that state is not open; `no PR` when a linked folder is dirty or unmerged and has no pull request; and the check state published for a linked folder's worktree, as an indicator, a count, and a word for what is counted. General SHALL show its change size chip and no pull request or checks chip. A folder with none of these SHALL show no facts line.

The facts line SHALL NOT wrap. Where the column is too narrow to show every chip in full, the pull request chip SHALL drop its `PR` prefix and the checks chip SHALL drop its word, each keeping its number. A chip SHALL NOT be truncated in the middle of its text. The full text of a shortened chip SHALL remain available as its accessible name and its tooltip. Choosing the pull request chip SHALL open the pull request, and choosing the checks chip SHALL show that folder's checks beneath its facts line, wherever those actions are available.

#### Scenario: Worktree named by its branch

- **WHEN** a worktree in the directory `folders-sidebar-reorder-all-rows` is on the branch `worktree-folders-sidebar-reorder-all-rows`
- **THEN** its card's title line shows `worktree-folders-sidebar-reorder-all-rows`, and `folders-sidebar-reorder-all-rows` is not shown on the card

#### Scenario: Detached worktree

- **WHEN** a worktree in the directory `bisect-crash` is on a detached HEAD
- **THEN** its card's title line shows the branch icon and `bisect-crash`

#### Scenario: Two checkouts on one branch

- **WHEN** a worktree in the directory `hotfix-copy` has been forced onto `main` while the project root checkout is also on `main`
- **THEN** the worktree's title line shows `main` followed by `hotfix-copy` in a muted colour, and General still shows its title with `main` beneath

#### Scenario: Worktree changes branch

- **WHEN** a terminal in a linked folder switches its worktree from `feat/a` to `feat/b`
- **THEN** the same card, in the same place with the same terminals, shows `feat/b`

#### Scenario: Linked folder named outside the tree

- **WHEN** a project with a linked folder whose worktree is on `feat/reorder-rows` is shown at phone width
- **THEN** the switcher lists that folder as `feat/reorder-rows`

#### Scenario: Pushed branch with a pull request

- **WHEN** a linked folder's worktree is on `feat/one-project-one-window`, every one of its four commits is pushed, nothing is uncommitted, the default branch lacks those commits, and it has pull request 350 with 23 checks running
- **THEN** its title line shows that branch in the ordinary text colour followed by `↑4`, and its facts line shows `PR #350` and a running indicator with `23 running`, with no change size chip

#### Scenario: Unpushed work on a branch with a pull request

- **WHEN** that worktree then gains uncommitted and unpushed work of 12 lines added and 3 removed, of which one commit is unpushed
- **THEN** its title line shows the branch in the accent colour followed by `↑5`, and its facts line shows `+12 −3`, `PR #350`, and the running indicator with `23 running`, on one line

#### Scenario: Worktree without a pull request

- **WHEN** a dirty linked folder's worktree has no pull request
- **THEN** its facts line shows the size of its unpushed work and `no PR`

#### Scenario: Pushed branch without a pull request

- **WHEN** a linked folder's worktree is unmerged, has nothing unpushed, and has no pull request
- **THEN** its label is drawn in the ordinary text colour with its arrow and number, and its facts line shows `no PR` and no change size chip

#### Scenario: Uncommitted work on a merged branch

- **WHEN** a linked folder's worktree holds uncommitted changes and no commit the default branch lacks
- **THEN** its label is drawn in the accent colour with no arrow, and its facts line shows the size of the uncommitted changes

#### Scenario: Clean worktree

- **WHEN** a linked folder's worktree holds nothing the default branch lacks, nothing unpushed, and has no pull request
- **THEN** its label is drawn in the ordinary text colour with no arrow and its card has no facts line

#### Scenario: Clean worktree with a merged pull request

- **WHEN** a linked folder's worktree is neither dirty nor unmerged and its pull request 352 is merged
- **THEN** its label is drawn in the ordinary text colour and its facts line shows `PR #352 merged`

#### Scenario: General on a clean default branch

- **WHEN** the project root checkout is on the default branch with no changes and nothing unpushed
- **THEN** General shows that branch in the ordinary text colour and no facts line

#### Scenario: General with changes

- **WHEN** the project root checkout holds uncommitted changes or unpushed commits
- **THEN** General shows its branch in the accent colour and a change size chip, and no pull request or checks chip

#### Scenario: Long branch name on an unmerged checkout

- **WHEN** an unmerged checkout's branch name is longer than the column is wide
- **THEN** the branch name is truncated with an ellipsis and the arrow and number are shown in full after it

#### Scenario: Narrow column

- **WHEN** the column is too narrow to show `+247 −13`, `PR #350`, and `23 running` in full
- **THEN** the facts line stays one line and shows `+247 −13`, `#350`, and the running indicator with `23`

#### Scenario: Plain folder

- **WHEN** a folder is a plain folder
- **THEN** its card shows its title line and no branch or facts line

### Requirement: A folder has a root chosen by the server

Every folder SHALL have a root directory that the server determines: the worktree path for a linked folder, and the project root for General and for a plain folder. The server SHALL resolve a folder's root from its own canonical worktree listing each time an operation needs it. A client SHALL name a folder by id only; a path supplied by a client SHALL NEVER define a folder's root or widen what a project may read or write.

#### Scenario: Files follow the folder

- **WHEN** a linked folder is selected
- **THEN** the Files pane lists that folder's worktree, and the project's root is unchanged

#### Scenario: A terminal created in a linked folder

- **WHEN** a user creates a terminal in a linked folder with no other directory to inherit
- **THEN** the terminal starts in that folder's worktree

#### Scenario: Client names a folder of another project

- **WHEN** a request names a folder id that does not belong to the request's project
- **THEN** the server refuses it before reading or changing anything

### Requirement: A terminal that creates a worktree moves into its folder

The terminal that created a worktree SHALL be the terminal of the project in whose process tree the Git command that registered the worktree ran. The server SHALL establish that from the terminal and from Git alone; it SHALL NOT depend on which agent, if any, is running in the terminal, and SHALL behave the same for an agent, a script, and a person typing the command. With the **Move terminals into new worktree folders** setting on, and unless that terminal's tab has opted out of moving, the server SHALL move that terminal into the worktree's folder as an ordinary folder move. A device on which that terminal was focused SHALL select the new folder and keep the terminal focused. The move SHALL be presented by the tree alone: no notice, banner, or prompt SHALL announce it. A user SHALL be able to move the terminal back by an ordinary folder move, and Terminay SHALL NOT move that terminal into that folder again on its own. When the command did not run in a terminal of the project, or the server cannot establish which terminal ran it, no terminal SHALL be moved. A worktree that already existed when the project was opened SHALL NOT cause any terminal to move.

#### Scenario: An agent creates a worktree

- **WHEN** an agent in a General terminal runs `git worktree add`
- **THEN** a linked folder for the worktree appears, that terminal is in it, the device that was looking at the terminal is still looking at it, and no notice is shown

#### Scenario: A person creates a worktree

- **WHEN** a user types `git worktree add` at the shell prompt of a General terminal
- **THEN** the same terminal is moved into the worktree's folder, with no notice

#### Scenario: Moving the terminal back

- **WHEN** the user drags that terminal's row onto General
- **THEN** the terminal is back in General, the linked folder remains with no terminals, and the terminal is not moved again

#### Scenario: Created outside the project's terminals

- **WHEN** a worktree is added from a shell that is not a terminal of the project
- **THEN** its folder appears with no terminals and no terminal moves

#### Scenario: Another terminal is sitting in the worktree

- **WHEN** one terminal creates a worktree while a second terminal's shell has changed directory into the new worktree's path
- **THEN** only the terminal that ran the command moves

### Requirement: Offering the move instead of making it

With the **Move terminals into new worktree folders** setting off, the server SHALL still create the worktree's folder and, unless that terminal's tab has opted out of moving, SHALL record an offer on it naming the terminal that created the worktree, in place of moving the terminal. Every device SHALL present that offer beneath the folder with **Move it here** and **Not now**. Accepting SHALL move the terminal as an ordinary folder move; declining SHALL clear the offer for every device. A terminal that created a worktree and is not in that worktree's folder SHALL show the worktree's name as a tag on its tree row.

#### Scenario: Setting off

- **WHEN** the setting is off and an agent in a General terminal creates a worktree
- **THEN** the linked folder appears with an offer naming that terminal, the terminal stays in General with a tag naming the worktree, and nothing else moves

#### Scenario: Accepting the offer

- **WHEN** the user chooses Move it here
- **THEN** the terminal is in the linked folder and the offer is gone on every device

#### Scenario: Declining the offer

- **WHEN** the user chooses Not now
- **THEN** the offer is gone on every device and the terminal stays in General with its tag

### Requirement: A tab can opt out of moving to a worktree it creates

Each terminal tab SHALL carry a **Move tab to worktree it creates** switch, offered in that tab's Edit terminal tab window and on by default. It SHALL be stored with the tab in server-owned workspace state and SHALL travel with the tab when it moves between folders, projects or windows. A tab that is not a terminal SHALL NOT show the switch, and the server SHALL refuse to store it on one.

With the switch off, a worktree created by that terminal SHALL still get its folder and SHALL still be attributed to that terminal, but the server SHALL neither move the terminal nor record an offer to move it, whatever the **Move terminals into new worktree folders** setting says. With the switch on, that setting SHALL decide between moving the terminal and offering the move. Changing the switch SHALL affect worktrees that appear afterwards only, and SHALL NOT limit any folder move a user makes.

#### Scenario: Default

- **WHEN** a user opens Edit terminal tab for a tab whose switch has never been changed
- **THEN** **Move tab to worktree it creates** is on

#### Scenario: A tab with the switch off creates a worktree

- **WHEN** a user turns the switch off for a General terminal, saves, and something in that terminal runs `git worktree add`
- **THEN** the worktree's folder appears with no terminals and no offer, and the terminal stays in General with a tag naming the worktree

#### Scenario: A tab outside General stays in its folder

- **WHEN** a terminal in a folder other than General has the switch off and creates a worktree
- **THEN** the terminal stays in the folder it was in

#### Scenario: Other tabs still move

- **WHEN** one terminal has the switch off and another terminal, whose switch is on, creates a worktree with the server setting on
- **THEN** the other terminal moves into the new worktree's folder

#### Scenario: The server setting is off as well

- **WHEN** the server setting is off and a terminal whose switch is off creates a worktree
- **THEN** the worktree's folder appears without an offer and the terminal stays where it is

#### Scenario: Turning the switch back on

- **WHEN** a user turns the switch back on after that terminal created a worktree with it off
- **THEN** the terminal stays where it is, and moves into the folder of the next worktree it creates

#### Scenario: Turning the switch off changes nothing already done

- **WHEN** a user turns the switch off for a terminal that was moved into a linked folder, or that a folder already offers to move
- **THEN** the terminal stays where it is and the offer stays until it is answered

#### Scenario: Cancelling the window

- **WHEN** a user changes the switch and chooses Cancel
- **THEN** the tab keeps the choice it had

#### Scenario: Another device

- **WHEN** a user turns the switch off on one device and opens Edit terminal tab for that tab on another
- **THEN** the switch is off there

#### Scenario: A file or folder tab

- **WHEN** a user opens the editor of a file tab or a folder tab, changes its name, and saves
- **THEN** the switch is not shown and the new name is saved

#### Scenario: The choice is kept

- **WHEN** a terminal whose switch is off is moved to another folder or project, or the server restarts
- **THEN** its switch is still off

#### Scenario: Moving the tab by hand

- **WHEN** a user moves a terminal whose switch is off into a worktree's folder
- **THEN** it moves as any terminal does

### Requirement: The capture setting

**Move terminals into new worktree folders** SHALL be a server setting, on by default. Changing it SHALL affect worktrees that appear afterwards only.

#### Scenario: Default

- **WHEN** a server has never had the setting changed
- **THEN** a terminal that creates a worktree is moved into its folder

#### Scenario: Changing the setting

- **WHEN** the setting is turned off while a terminal captured earlier sits in a linked folder
- **THEN** that terminal stays where it is

### Requirement: Folder context menu

A folder row SHALL offer a context menu. For a linked folder and for General in a Git project it SHALL offer Commit & push with AI, Pull from origin, Copy path, Copy relative path, Open shell in folder, and Reveal in OS, each acting on that folder's worktree and each subject to the same Git and host constraints as the worktree action it performs. A linked folder SHALL additionally offer Rename worktree and Delete worktree, and SHALL NOT offer Rename folder. A plain folder SHALL offer Rename folder, Delete folder, Copy path, Open shell in folder, and Reveal in OS, acting on the project root, and SHALL offer no Git action. General in a project that is not a Git repository SHALL offer Copy path, Open shell in folder, and Reveal in OS. Open shell in folder SHALL create the terminal in that folder.

#### Scenario: Linked folder menu

- **WHEN** a user opens the context menu on a linked folder
- **THEN** it offers Commit & push with AI, Pull from origin, Rename worktree, Delete worktree, Copy path, Copy relative path, Open shell in folder, and Reveal in OS, and no Rename folder

#### Scenario: Plain folder menu

- **WHEN** a user opens the context menu on a plain folder
- **THEN** it offers Rename folder, Delete folder, Copy path, Open shell in folder, and Reveal in OS, and no pull, commit, or worktree action

#### Scenario: Open shell in folder

- **WHEN** a user chooses Open shell in folder on a linked folder
- **THEN** a terminal is created in that folder, starting in its worktree

#### Scenario: Pull is not possible

- **WHEN** a linked folder's worktree has no remote to pull from
- **THEN** Pull from origin is unavailable for the same reason the worktree action reports

### Requirement: Projects without Git

In a project whose root is not inside a Git repository, the Folders tree SHALL show General and any plain folders only. No folder SHALL show a branch line, no terminal SHALL be tagged or offered a move, and no Git action SHALL be offered. If the project root later becomes a repository, General and its worktrees SHALL gain their Git presentation without a restart.

#### Scenario: A folder of notes

- **WHEN** a project is opened on a directory with no repository and the user creates several terminals
- **THEN** every terminal is in General, no row shows a branch, and nothing is suggested

#### Scenario: Repository initialised later

- **WHEN** `git init` is run at the project root
- **THEN** General shows the new branch without the project being reopened

### Requirement: Activating a terminal selects its folder

Wherever a terminal is activated from outside its folder, including the Home dashboard, the Agents pane, a notification, tab peek, a compact switcher, and an MCP focus request, the device SHALL select that terminal's folder before focusing it.

#### Scenario: From the dashboard

- **WHEN** a user activates a dashboard row for a terminal in a folder that is not selected
- **THEN** its project is shown with that folder selected and that terminal focused

### Requirement: Folders on a compact workspace

On a compact workspace the Folders tree SHALL NOT be presented as a column. The unified switcher's folder tree SHALL list each project's folders, with each folder's panels beneath it, so that a panel in any folder is reachable from the switcher. Each folder in the switcher SHALL offer the same folder context-menu actions as the Folders tree and a new terminal for the default shell and for each available terminal launcher, so that every folder context-menu action and every launcher reachable on a wide window is reachable at phone width for a project on the window's current server.

#### Scenario: Phone width

- **WHEN** a project with General and one linked folder is shown at phone width
- **THEN** no Folders column is present, and the switcher lists both folders with their terminals

#### Scenario: Deleting a worktree at phone width

- **WHEN** a user opens a linked folder's ⋯ menu in the switcher and chooses Delete worktree
- **THEN** the same confirmation and deletion run as from the Folders tree's context menu

### Requirement: Creating a terminal from a folder card

Every open folder's block in the Folders tree SHALL end with a New terminal row. Choosing the row's label SHALL select that folder and create a terminal in it exactly as the project's New terminal command does while that folder is selected, and SHALL focus the new terminal. The row SHALL be present whether or not the folder already holds panels, and SHALL come after any offer shown beneath the folder.

While the pointer is over the row, or focus is within it, the row SHALL show at its trailing end one launcher button for the default shell followed by one launcher button for each available terminal launcher, in the order the server lists them. Where the device has no hover, the launcher buttons SHALL be shown at all times. Each launcher button SHALL show its launcher's icon, SHALL have the launcher's name as its accessible name, and SHALL show a tooltip naming what it starts. Choosing the default shell's button SHALL do what choosing the label does. Choosing a launcher's button SHALL select that folder and create a terminal in it that starts the launcher's agent, and SHALL focus the new terminal. A launcher that becomes unavailable SHALL disappear from every row without a reload, and one that becomes available SHALL appear. A tree that only lists, such as a tab peek, SHALL show no New terminal row.

#### Scenario: New terminal in an empty linked folder

- **WHEN** a user chooses the New terminal label on a linked folder that holds no panels
- **THEN** a terminal is created in that folder, starting in its worktree, the folder is selected, and the terminal is focused

#### Scenario: New terminal in a folder that has terminals

- **WHEN** a user chooses the New terminal label on a folder that holds one terminal while another folder is selected
- **THEN** the folder holds two terminals, it becomes the selected folder, and the new terminal is focused

#### Scenario: Hovering the row

- **WHEN** Claude Code and Codex launchers are available and a user moves the pointer over a folder's New terminal row
- **THEN** the row shows three launcher buttons at its end: the default shell, Claude Code, and Codex

#### Scenario: Not hovering

- **WHEN** the pointer is not over a New terminal row and focus is not within it, on a device with hover
- **THEN** the row shows its label and no launcher buttons

#### Scenario: Launching an agent

- **WHEN** a user chooses the Claude Code button on a linked folder's New terminal row
- **THEN** a terminal is created in that folder, starting in its worktree, Claude Code starts in it, the folder is selected, and the terminal is focused

#### Scenario: Tooltip

- **WHEN** a user rests the pointer on the Codex button
- **THEN** a tooltip says it starts a new Codex terminal

#### Scenario: Keyboard

- **WHEN** a user moves focus with Tab into a New terminal row
- **THEN** the launcher buttons are shown and each can be reached and chosen from the keyboard

#### Scenario: Harness switched off

- **WHEN** a user switches off the Codex harness in Settings while the tree is shown
- **THEN** the Codex button no longer appears on any New terminal row

#### Scenario: No agents available

- **WHEN** no terminal launcher is available
- **THEN** hovering the New terminal row shows only the default shell's button

### Requirement: Reordering folders from the tree

Every folder card, General included, SHALL be reorderable to any place in the project’s folder order by carrying its title line under the Carrying a folder by its title requirement. Releasing a carried card SHALL ask the server to commit the new order; the tree SHALL present the order the server committed. Reordering SHALL NOT select a folder, start a terminal move, or open a menu. A tree that only lists, such as a tab peek, SHALL offer no reordering.

While a card is dragged it SHALL be drawn lifted above the other cards and SHALL follow the pointer along the vertical axis only, never moving sideways. The other cards SHALL slide to open the place the dragged card would take if released, and on release the card SHALL settle into that place. Where the device asks for reduced motion, the cards SHALL take their new places without animation.

#### Scenario: Dragging a folder up

- **WHEN** a project lists General, alpha, and beta, and a user drags beta's title above alpha and releases
- **THEN** the tree lists General, beta, alpha, and every other device showing the project lists the same order

#### Scenario: Dragging a folder above General

- **WHEN** a project lists General, alpha, and beta, and a user drags beta's title above General and releases
- **THEN** the tree lists beta, General, alpha, and every other device showing the project lists the same order

#### Scenario: Dragging General

- **WHEN** a project lists General, alpha, and beta, and a user drags General's title below beta and releases
- **THEN** the tree lists alpha, beta, General, and a reload shows the same order

#### Scenario: Keyboard reorder

- **WHEN** beta is last of three folders, its title row has focus, and the user presses Alt with the up arrow twice and then once more
- **THEN** beta is first after the second press, the third press changes nothing, and the title row keeps focus throughout

#### Scenario: The card follows the pointer vertically

- **WHEN** a user presses a card's title and moves the pointer down and to the right
- **THEN** the card moves down with the pointer, its horizontal position does not change, and the card it passes slides up into the place it left

#### Scenario: Reduced motion

- **WHEN** the device asks for reduced motion and a user drags a card to a new place and releases
- **THEN** the cards are in the new order with no sliding or settling animation

### Requirement: Linked folder details tooltip

A linked folder's card SHALL show a details tooltip when the pointer has rested on its title line for one second, and when keyboard focus has rested on the card for one second. The pointer resting on the folder's activity icon, or on a control on the title line, SHALL NOT count as resting on the title line: moving onto the activity icon SHALL cancel a pending details tooltip and close a shown one, and the activity icon SHALL show its own tooltip instead. The tooltip SHALL NOT appear sooner. It SHALL show three labelled lines in this order: `Branch`, the branch of the worktree, or `detached at` and the short commit when the worktree has no branch; `Worktree`, the name of the worktree's directory; and `Location`, the worktree's path as the server reports it. Each line SHALL be a single unwrapped line. A location too long for the tooltip SHALL be truncated at its start with an ellipsis, so that the end of the path is shown; a branch or worktree name too long SHALL be truncated at its end.

The tooltip SHALL close when the pointer leaves the title line, when focus leaves the card, on Escape, on a press, when the tree scrolls, when a drag starts, and when the folder's menu opens, and a pending tooltip SHALL be cancelled by any of these. The tooltip SHALL NOT receive pointer input, SHALL NOT be clipped by the Folders column, and SHALL stay inside the window. Its content SHALL be exposed to assistive technology as the card's description. General and plain folders SHALL show no details tooltip.

#### Scenario: Resting on a worktree

- **WHEN** the pointer rests for one second on the title line of a linked folder whose worktree is on `feat/reorder-rows` in `/Users/mark/Projects/terminay/.claude/worktrees/reorder-rows`
- **THEN** a tooltip shows `Branch` `feat/reorder-rows`, `Worktree` `reorder-rows`, and `Location` with that path, on three lines

#### Scenario: Passing over a worktree

- **WHEN** the pointer crosses a linked folder's title line and leaves it within one second
- **THEN** no tooltip is shown

#### Scenario: Long location

- **WHEN** the tooltip is shown for a worktree whose path is wider than the tooltip
- **THEN** the location is one line that begins with an ellipsis and ends with the worktree's directory name

#### Scenario: Detached worktree

- **WHEN** the tooltip is shown for a worktree on a detached HEAD at commit `16be2864`
- **THEN** its first line shows `Branch` `detached at 16be2864`

#### Scenario: Keyboard focus

- **WHEN** keyboard focus rests on a linked folder's card for one second
- **THEN** the tooltip is shown, and pressing Escape closes it

#### Scenario: Opening the menu

- **WHEN** a user opens a linked folder's menu while its tooltip is shown or pending
- **THEN** the tooltip is not shown beside the menu

#### Scenario: General

- **WHEN** the pointer rests on General's title line for one second
- **THEN** no details tooltip is shown

#### Scenario: Resting on the activity icon

- **WHEN** a linked folder is being pulled and the pointer moves from its label onto its pull icon while the details tooltip is pending or shown, and rests there
- **THEN** the details tooltip is cancelled or closed, and the icon's tooltip `Pulling from origin…` is shown in its place

### Requirement: The Folders tree lists every panel

Under each folder, the Folders tree SHALL list every panel that folder holds, of every kind a project can open as a tab: terminals, files (including documentation files), and folder tabs. A terminal SHALL be listed wherever the project is open. A file or folder tab SHALL be listed on a device that has that folder's tabs loaded, which is every folder the device has shown since it opened the project. Rows SHALL appear in the folder's panel order, the same order the compact switcher lists them, and a panel SHALL have exactly one row. A terminal's row SHALL show its status indicator and title. Any other panel's row SHALL show an icon for its kind in the place of the status indicator, and the same title its tab shows. Every row SHALL be a single unwrapped line that truncates with an ellipsis.

The row of the focused panel SHALL be highlighted as active, whatever its kind, and no other row SHALL be. Selecting a row SHALL select its folder, present that folder's layout, and focus that panel. A row SHALL offer what its panel's tab offers and nothing more: a terminal's row SHALL offer that terminal's tab context menu, renaming from the row, and dragging onto another folder to move it there; the row of a file or folder tab, whose tab has no context menu, no rename, and no move between folders, SHALL offer none of the three.

A folder SHALL count as empty, for its placeholder and for the tint of a selected folder with no active row, only when it holds no panel of any kind. The New terminal row SHALL follow the folder's last panel row.

#### Scenario: A folder with mixed panels

- **WHEN** a folder holds a terminal, an open file, and a folder tab, in that panel order
- **THEN** its card lists three rows in that order: the terminal with its status indicator, the file with a file icon, and the folder tab with a folder icon, each titled as its tab is
- **AND** the New terminal row follows them

#### Scenario: A documentation file

- **WHEN** a user opens a documentation file as a tab
- **THEN** the folder that holds it gains a row for it, titled as its tab is

#### Scenario: Opening and closing a file

- **WHEN** a user opens a file in a folder and later closes its tab
- **THEN** a row for it appears in that folder's card when it opens and is gone when it closes

#### Scenario: Selecting a file row in another folder

- **WHEN** a user selects a file's row in a folder that is not the selected one
- **THEN** that folder becomes the selected folder, its layout is presented, that file's panel is focused, and its row is the one highlighted

#### Scenario: A focused file

- **WHEN** the focused panel is a file
- **THEN** that file's row is highlighted and no terminal row is

#### Scenario: A file row offers what its tab offers

- **WHEN** a user right-clicks, double-clicks, or tries to drag a file's row
- **THEN** no terminal menu opens, no name field opens, and no drag starts
- **AND** a terminal's row in the same folder still offers all three

#### Scenario: A folder holding only files

- **WHEN** a folder holds one open file and no terminal
- **THEN** its card lists that file's row and shows no empty-folder placeholder

#### Scenario: Agreement with the compact switcher

- **WHEN** the same project is read in the Folders tree and in the compact switcher
- **THEN** each folder lists the same panels in the same order in both

### Requirement: Collapsing a folder in the tree

Every folder card in the Folders tree SHALL carry a collapse control at the leading end of its title line, General included. Activating it SHALL collapse an open folder to its title line alone, hiding its branch line, its facts line, its checks, its panel rows, and its New terminal row, and SHALL open a collapsed folder again. Collapsing or opening a folder SHALL NOT select it, close a panel, or stop a terminal. With focus on a folder's title row, the Left arrow key SHALL collapse an open folder and the Right arrow key SHALL open a collapsed one. The title row SHALL state to assistive technology whether the folder is open. A tree that only lists, such as a tab peek, SHALL show no collapse control and SHALL draw every folder open.

A collapsed folder's title line SHALL show one status indicator for all of its terminals: the most urgent state among them, in the order blocked, waiting, working, done. It SHALL show no indicator when every terminal in the folder is idle or the folder holds none. An open folder's title line SHALL show no such indicator, because each terminal row shows its own. A collapsed folder that is selected SHALL have its title line tinted, since no row can show where the user is. An unanswered offer to move a terminal into a folder SHALL stay visible while that folder is collapsed.

Which folders are collapsed SHALL belong to the current device and project, stored with device preferences under the selected server and opaque project id. It SHALL NOT sync to another device and SHALL NOT belong to canonical project state. A device with no preference SHALL draw every folder open.

#### Scenario: Collapsing a folder

- **WHEN** a user activates the collapse control on an open folder's title line
- **THEN** the card shows its title line alone, with no branch line, facts line, panel rows, or New terminal row
- **AND** the selected folder and the panel in front are unchanged

#### Scenario: Opening a collapsed folder

- **WHEN** a user activates the control on a collapsed folder's title line
- **THEN** the card shows everything it showed before it was collapsed

#### Scenario: One status for a collapsed folder

- **WHEN** a collapsed folder holds an idle terminal, a working terminal, and a waiting terminal
- **THEN** its title line shows one indicator, in the waiting state

#### Scenario: A quiet collapsed folder

- **WHEN** every terminal in a collapsed folder is idle
- **THEN** its title line shows no status indicator

#### Scenario: An open folder

- **WHEN** a folder is open and one of its terminals is working
- **THEN** that terminal's row shows the working state and the folder's title line shows no status indicator

#### Scenario: Selecting a collapsed folder

- **WHEN** a user selects a collapsed folder by its title
- **THEN** that folder's layout is presented, the folder stays collapsed, and its title line is tinted

#### Scenario: From the keyboard

- **WHEN** a folder's title row has focus and a user presses Left, then Right
- **THEN** the folder collapses, then opens

#### Scenario: Restart or reload

- **WHEN** the same device restarts or reloads
- **THEN** each project's folders are collapsed or open as they were left

#### Scenario: Another device

- **WHEN** a user collapses a folder on one device
- **THEN** no other device and no other project is affected

### Requirement: Carrying a folder by its title

A folder card SHALL be reordered by its title line, and SHALL show no separate drag grip. A press on the title line that then travels more than a small distance SHALL carry the card, under the rules for reordering folders from the tree. A press that is released before travelling that far SHALL be a click: it SHALL select the folder and carry nothing. A press that begins on a control of the title line, such as the collapse control or the menu button, SHALL be that control's and SHALL carry nothing however far it travels. Carrying a card SHALL NOT select a folder. A touch on the title line SHALL scroll the tree rather than carry the card. With focus on a folder's title row, Alt with the Up or Down arrow key SHALL move that folder one place, SHALL do nothing at the end of the order it points to, and SHALL keep focus on that folder's title row. A tree that only lists, such as a tab peek, SHALL carry no card.

#### Scenario: Dragging a title

- **WHEN** a user presses a folder's title and moves the pointer down past the next folder before letting go
- **THEN** the card is carried with the pointer and takes the place it is released over
- **AND** the folder that was selected is still the selected folder

#### Scenario: A press that barely moves

- **WHEN** a user presses a folder's title, moves the pointer a few pixels, and lets go
- **THEN** that folder is selected and the order of the folders is unchanged

#### Scenario: A press on a control

- **WHEN** a user presses the collapse control and drags well away before letting go
- **THEN** no card is carried and the order of the folders is unchanged

#### Scenario: From the keyboard

- **WHEN** a folder's title row has focus and a user presses Alt with Up
- **THEN** the folder moves up one place and its title row still has focus

### Requirement: Worktree capture holds across a server restart

A terminal session that the server re-adopts after a restart SHALL be attributed as the creator of a worktree exactly as a terminal launched by the running server is. That includes a restart caused by an update. Attribution SHALL NOT depend on whether the terminal's shell was started before or after the current server run. A server run SHALL recognise only terminal sessions it owns, either launched or re-adopted. A session that has ended SHALL NOT be attributed again after a restart.

#### Scenario: A terminal kept across an update creates a worktree

- **WHEN** a General terminal is kept running through a server restart, and afterwards runs `git worktree add`
- **THEN** that terminal moves into the new worktree's folder, as it would have before the restart

#### Scenario: A terminal opened after the restart creates a worktree

- **WHEN** a terminal opened after a server restart runs `git worktree add`
- **THEN** that terminal moves into the new worktree's folder

#### Scenario: The previous run ended without cleaning up

- **WHEN** the previous run of the server ended without closing, leaving its socket behind, and a kept terminal then runs `git worktree add`
- **THEN** the new run is listening at the same address and that terminal is moved

#### Scenario: A session that ended before the restart

- **WHEN** a report arrives naming a terminal session that ended before the server restarted
- **THEN** no terminal is attributed and nothing moves

### Requirement: Terminal rows take their tab's colour

A terminal's row in the Folders tree SHALL be drawn in that terminal's tab colour. The active terminal's row SHALL be filled as that terminal's tab is filled when active, so the two highlights match. A terminal row whose tab colour differs from its project's colour SHALL carry that colour as an edge on its leading side while it is not the active row. A terminal row in its project's colour SHALL carry no edge.

#### Scenario: Active row matches its tab

- **WHEN** a terminal coloured green in a purple project is the focused terminal
- **THEN** its row is filled with the same green fill as its active tab, not the project's purple

#### Scenario: Inactive row coloured apart from its project

- **WHEN** a terminal coloured green in a purple project is not the focused terminal
- **THEN** its row carries a green edge on its leading side and no fill

#### Scenario: Inactive row in the project's colour

- **WHEN** a terminal in the project's colour is not the focused terminal
- **THEN** its row carries no edge and no fill

### Requirement: A folder shown for the first time keeps the tree's git facts

A window SHALL draw a folder it shows for the first time from the last worktree listing it holds for that project and the project's own root, until that folder's own listing arrives. This applies to the folder's Folders tree, its Changes pane and the Git badges in its Files pane. While that first listing is outstanding, no card SHALL lose its facts line or the branch in its label for that reason. Every other rule for drawing a card still holds.

#### Scenario: A terminal that creates a worktree is moved into its new folder

- **WHEN** an open linked folder `alpha` shows `+2` and `no PR` on its facts line, and a terminal in General runs `git worktree add ../gamma-tree -b gamma`, which moves the terminal into the new folder `gamma` and brings `gamma` to the front
- **THEN** at every moment until `gamma`'s own listing arrives, `alpha`'s card shows its label `alpha` and a facts line with `+2` and `no PR`

#### Scenario: A folder is selected for the first time

- **WHEN** an open linked folder `alpha` shows its facts line and the user selects the linked folder `beta`, which the window has not shown before
- **THEN** at every moment while `beta` comes to the front, `alpha`'s card shows its label and its facts line

#### Scenario: The folder's own listing replaces the one it started from

- **WHEN** a folder shown for the first time started from a held listing, and its own listing arrives with different facts
- **THEN** its cards show the facts of its own listing

### Requirement: A held listing stays within its project and root

A window SHALL hold at most one worktree listing per project, for the root the project had when the listing was taken. A window SHALL NOT draw a listing for another project, or for the same project once that project's root has changed.

#### Scenario: A listing is never drawn for another project

- **WHEN** a window holds a listing for project A, holds none for project B, and shows a folder of project B for the first time
- **THEN** project B's tree shows nothing from project A's listing, and draws as it does before any listing has arrived until its own listing arrives

#### Scenario: Each project starts from its own listing

- **WHEN** a window holds a listing for project A and one for project B, and shows a folder of project B for the first time
- **THEN** that folder starts from project B's listing

#### Scenario: A listing from an earlier root is not drawn

- **WHEN** a project's root changes from one checkout to another and back, and a folder of the project is then shown for the first time
- **THEN** it does not start from a listing taken while the project had the other root

### Requirement: A folder's own listing settles what it started from

When the first listing of a folder shown for the first time fails, the folder SHALL keep drawing the listing it started from, and SHALL report the failure as it reports any failed Git refresh. When that listing arrives and says the root has no repository or no worktrees, it SHALL replace the held listing.

#### Scenario: A failed first listing keeps what was shown

- **WHEN** a folder shown for the first time started from a held listing and its first listing request fails
- **THEN** its cards keep the facts they showed, and the Git failure is reported

#### Scenario: An empty listing replaces what was shown

- **WHEN** a folder shown for the first time started from a held listing, and its own listing arrives with no worktrees
- **THEN** its cards show no facts from the held listing, and the window holds the empty listing for the project

### Requirement: A linked folder being deleted shows it on its title line

While the removal of a linked folder's worktree is in progress, from the moment the removal is confirmed until it settles, whether the worktree is removed alone or as one target of a bulk deletion, and whether or not the folder is the one selected, that folder's title line SHALL show an animated trash icon in the place of its branch icon. The icon SHALL carry the tooltip and the accessible status `Deleting worktree…`, and the folder's row SHALL be marked busy for assistive technology. The card SHALL NOT gain or lose a line: its facts line, when it has one, stays shown. While the icon is shown the whole card, its head, its terminal rows, and its New terminal row together, SHALL be drawn at 40% opacity. A card whose worktree is not being removed SHALL show no such icon and SHALL be drawn at full opacity. General and a plain folder SHALL never show it. Under a reduced-motion preference the icon SHALL NOT move. When a removal is refused or fails, the branch icon SHALL return and the card SHALL be drawn at full opacity.

#### Scenario: Deleting one worktree

- **WHEN** the user confirms Delete worktree on the linked folder `alpha` while another linked folder `beta` exists
- **THEN** the title line of `alpha` shows the trash icon, labelled `Deleting worktree…`, in place of its branch icon until the removal settles, and the card of `beta` keeps its branch icon

#### Scenario: The whole card is dimmed

- **WHEN** a linked folder that holds two terminals is being deleted
- **THEN** its label, the trash icon, both terminal rows, and its New terminal row are drawn at 40% opacity, and every other card is drawn at full opacity

#### Scenario: Facts stay put

- **WHEN** a linked folder whose card shows a change size chip and a pull request chip is being deleted
- **THEN** its card still shows both chips on its facts line, and its header band keeps its height

#### Scenario: Bulk deletion

- **WHEN** a confirmed bulk deletion of three clean worktrees is running
- **THEN** the title line of each worktree not yet removed shows the trash icon until its own removal settles

#### Scenario: Removal refused

- **WHEN** the server refuses the removal of a linked folder's worktree
- **THEN** its title line shows its branch icon again and its card returns to full opacity

#### Scenario: Reduced motion while deleting

- **WHEN** the device asks for reduced motion and a linked folder is being deleted
- **THEN** its trash icon is shown and does not move

### Requirement: A folder being pulled shows it on its title line

While a pull from origin of a folder's worktree is in progress, from the moment the pull is requested until it settles, whether the folder is General or a linked folder and whether or not it is the one selected, that folder's title line SHALL show an animated pull icon, an arrow dropping into a line, in the place of its folder icon or branch icon. The icon SHALL carry the tooltip and the accessible status `Pulling from origin…`, the folder's row SHALL be marked busy for assistive technology, and, unless the worktree is also being deleted, the card SHALL be drawn at full opacity. The card SHALL NOT gain or lose a line: its branch line and facts line, when it has them, stay shown. A card whose worktree is not being pulled SHALL show no such icon, and a plain folder SHALL never show it. When the card's worktree is also being deleted, the card SHALL show the trash icon and not the pull icon, and SHALL be drawn as the deletion requirement says. Under a reduced-motion preference the icon SHALL NOT move. When the pull settles, applied, refused, or failed, the folder icon or branch icon SHALL return, unless a deletion of the worktree is still in progress, in which case the trash icon stays.

#### Scenario: Pulling a linked folder

- **WHEN** the user chooses Pull from origin on the linked folder `alpha` while another linked folder `beta` exists
- **THEN** the title line of `alpha` shows the pull icon, labelled `Pulling from origin…`, in place of its branch icon until the pull settles, and the card of `beta` keeps its branch icon

#### Scenario: Pulling General

- **WHEN** the user chooses Pull from origin on General in a Git project
- **THEN** General's title line shows the pull icon in place of its folder icon until the pull settles, and no line is added beneath its branch line

#### Scenario: Facts stay put, the card stays bright

- **WHEN** a linked folder whose card shows a change size chip is being pulled
- **THEN** its card still shows the chip, keeps its height, and is drawn at full opacity

#### Scenario: Pull fails

- **WHEN** the server refuses the pull of a folder's worktree
- **THEN** its title line shows its folder icon or branch icon again

#### Scenario: Pulled and deleted at once

- **WHEN** a linked folder's worktree is being pulled and is then also being deleted, and the pull settles before the removal
- **THEN** its title line shows the trash icon and its card is drawn at 40% opacity from the moment the removal is confirmed until the removal settles, and the pull icon is not shown again

#### Scenario: Reduced motion while pulling

- **WHEN** the device asks for reduced motion and a folder is being pulled
- **THEN** its pull icon is shown and does not move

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
- **THEN** the folder's name, "No terminals are open in this folder." and a New terminal row with its shortcut sit in one column as wide as the pane, and New terminal is not a filled button

#### Scenario: A linked folder's empty page
- **WHEN** a linked folder with no terminals is shown
- **THEN** its New terminal row says the worktree path a new terminal starts in

#### Scenario: Starting a terminal from an empty folder
- **WHEN** the user activates New terminal in an empty folder
- **THEN** a terminal opens in that folder and in no other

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
