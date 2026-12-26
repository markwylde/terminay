## ADDED Requirements

### Requirement: Expanding or collapsing a folder disturbs no other folder

Expanding or collapsing a folder in the Explorer SHALL start or stop that
folder's watch, and those of the expanded folders inside it, and no other. It
SHALL NOT list any other folder again. A folder that already has rows SHALL keep
them, with no loading line, while it is read again. A folder inside a collapsed
folder SHALL NOT be watched, and SHALL be read again when it is next shown.

#### Scenario: One folder among several is toggled

- **WHEN** several folders are expanded and the user expands or collapses another
- **THEN** only that folder's watch is started or stopped, and only that folder is
  listed
- **AND** no other folder's rows move or show a loading line

#### Scenario: An expanded folder inside a collapsed one

- **WHEN** a folder holding an expanded folder is collapsed and later expanded
- **THEN** neither is watched while it is collapsed
- **AND** both are watched and read again once shown

#### Scenario: The tree is reloaded

- **WHEN** the user presses Reload with folders expanded
- **THEN** every row stays in place while the folders are read again

### Requirement: A folder that has gone leaves the tree quietly

When the server reports that a folder below the Explorer's root is not there, the
Explorer SHALL read that folder's parent again and SHALL NOT raise a workspace
failure. A folder its parent no longer lists SHALL leave the tree and SHALL NOT be
requested or watched again. A folder its parent still lists SHALL say in its own
place in the tree that it cannot be found. A missing root SHALL be reported as an
Explorer failure. A folder replaced on disk under the same name SHALL be watched
afresh.

#### Scenario: An expanded folder is deleted

- **WHEN** an expanded folder is deleted outside Terminay and the user then
  expands or collapses other folders
- **THEN** the deleted folder and everything under it are gone from the tree
- **AND** no request is made for it and no failure appears above the workspace

#### Scenario: A folder is expanded just after it was deleted

- **WHEN** the user expands a folder that no longer exists
- **THEN** its row is removed and no failure appears above the workspace

#### Scenario: The parent still lists the folder

- **WHEN** a folder cannot be found but its parent still lists it
- **THEN** the tree says so under that folder's row

#### Scenario: The root is missing

- **WHEN** the Explorer's root cannot be found
- **THEN** a bounded Explorer failure is reported

#### Scenario: A folder is replaced on disk

- **WHEN** an expanded folder is deleted and made again under the same name
- **THEN** its new contents are listed and its watch is started again

## MODIFIED Requirements

### Requirement: A superseded or failed watch attempt leaves no watch running

The Explorer SHALL keep exactly one watch for each folder it shows. When a folder
is hidden, or the Explorer closes, before that folder's watch has started or its
subscription has returned, the Explorer SHALL stop that watch and release that
subscription. When subscribing to a watch that was started fails, the Explorer
SHALL stop that watch. No watch for a folder that is not shown, and no watch left
by a failed subscription, SHALL remain running.

#### Scenario: Another folder is expanded while a watch is starting

- **WHEN** a folder's watch is still being subscribed and another folder is then
  expanded
- **THEN** the first folder keeps the watch that is starting
- **AND** each expanded folder has exactly one watch

#### Scenario: A folder is collapsed while its watch is starting

- **WHEN** a folder is expanded and then collapsed before its watch subscription
  returns
- **THEN** the watch started for it is stopped and its subscription released
- **AND** no watch remains for that folder

#### Scenario: A subscription fails

- **WHEN** subscribing to a watch that was started for a folder fails
- **THEN** that watch is stopped
- **AND** no watch remains for that folder
