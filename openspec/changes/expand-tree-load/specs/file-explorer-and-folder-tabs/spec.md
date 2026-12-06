## ADDED Requirements

### Requirement: Directory listings belong to the tree load that requested them

A Folder tab's tree SHALL treat each directory listing as belonging to the tree
load that requested it. When the tree is replaced while a directory expansion is
still in flight, the older listing MUST NOT be merged into the newer tree,
whether it resolves or fails. Re-expanding a folder that already holds loaded
children SHALL keep those children rather than reset them.

#### Scenario: Refresh while a directory expansion is in flight

- **WHEN** the user expands a folder and, before its listing resolves, the tree
  is refreshed and its root is listed again
- **THEN** the in-flight listing is discarded and no child from the replaced
  tree load appears under the refreshed tree

#### Scenario: Navigation while a directory expansion is in flight

- **WHEN** the user expands a folder and, before its listing resolves, the tree
  moves to another folder
- **THEN** the in-flight listing is discarded and no child from the replaced
  tree load appears under the new folder's tree

#### Scenario: A superseded expansion fails after the tree is replaced

- **WHEN** a directory expansion is still in flight when the tree is refreshed,
  and its listing then fails
- **THEN** no load error from the superseded expansion appears in the refreshed
  tree

#### Scenario: Re-expanding a folder that already has children

- **WHEN** the user collapses and expands a folder whose children were already
  loaded
- **THEN** the loaded children are kept, and no listing issued by the
  re-expansion replaces them
