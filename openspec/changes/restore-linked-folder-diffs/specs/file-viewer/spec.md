## MODIFIED Requirements

### Requirement: Server file surface registration

Every server composition, standalone and embedded Desktop alike, SHALL register
the file-session surface, the Git diff projection (`file.get-git-diff`), the
mutation-revision query (`file.mutation-revision`), and the bounded sparse save
command (`file.save-sparse`) from one shared implementation before a connected
panel is usable. Each request SHALL name its project, and SHALL resolve its path
against the canonical root of that project or the server-resolved root of the
named folder.

#### Scenario: Panel becomes usable

- **WHEN** a connected file panel is presented against an embedded Desktop server or a standalone server
- **THEN** the file-session surface, diff projection, mutation-revision query, and bounded sparse save command are already registered

#### Scenario: Standalone server diffs a modified tracked file

- **WHEN** a client asks a standalone server for the Git diff of a tracked file modified since `HEAD`
- **THEN** the server reports the file as tracked and returns its working tree versus `HEAD` hunks

#### Scenario: Standalone server saves a sparse draft

- **WHEN** a client reads a file's mutation revision from a standalone server and sends a sparse save with that revision
- **THEN** the server applies the edits to the file

#### Scenario: Stale sparse save

- **WHEN** a sparse save names a revision the file no longer has
- **THEN** the server refuses it and leaves the file unchanged

#### Scenario: Target outside the named project

- **WHEN** a diff, mutation-revision or sparse-save request names a path outside the named project's or folder's root, or a sparse save names a root other than that project's or folder's
- **THEN** the server refuses the request

#### Scenario: Sparse save without a project

- **WHEN** a sparse save arrives without a project id
- **THEN** the server refuses it instead of searching open projects for a matching root

#### Scenario: Folder-scoped request

- **WHEN** a request names a folder of the project
- **THEN** the server resolves that folder's root for the request and diffs or saves the file in it

#### Scenario: Linked folder diff for a subfolder project

- **WHEN** a client requests a diff for a modified tracked file in a linked worktree folder and the project opens a subfolder of the repository
- **THEN** the server reports the file as tracked and returns its hunks against the linked worktree's HEAD
