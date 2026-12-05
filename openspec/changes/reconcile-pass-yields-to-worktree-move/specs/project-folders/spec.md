## MODIFIED Requirements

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
