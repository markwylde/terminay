## ADDED Requirements

### Requirement: A folder tab has a page header and fits a phone
A folder tab SHALL open under a page header with the folder's name, its path, its counts and Refresh. From 600px its views SHALL be tabs. Under 600px the views SHALL be a View menu and Refresh SHALL be under More, so nothing is cut off. Loading, an empty folder and a failure SHALL be the shared placeholder, empty state and banner. The tree, list, thumbnail and gallery themselves SHALL be unchanged.

#### Scenario: A folder on a phone
- **WHEN** a folder tab is 390px wide
- **THEN** its name, a View menu and More fit on one row and the page does not scroll sideways

### Requirement: Panes keep their rows and use shared states
The Explorer, Documentation and Changes panes SHALL keep their rows, indent, drag and drop and keyboard. What they say when empty, loading or failed SHALL use the shared parts at the size of a row, and their colours SHALL be the shared tokens, with Git's file-state colours kept.

#### Scenario: A folder that is not a repository
- **WHEN** the Changes pane shows a folder with no repository
- **THEN** it says so in one sentence, in the shared empty state

### Requirement: The name dialog says when the name is missing
The dialog for a new file, a new folder or a rename SHALL use the shared field and buttons. Its button SHALL always be pressable, and pressing it with no name SHALL say "Enter a name." on the field and keep focus there.

#### Scenario: Creating a file with no name
- **WHEN** a user presses Create with the name empty
- **THEN** the field says Enter a name. and no file is made
