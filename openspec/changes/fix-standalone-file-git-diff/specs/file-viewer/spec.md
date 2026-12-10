## RENAMED Requirements

- FROM: `### Requirement: Embedded Desktop file surface registration`
- TO: `### Requirement: Server file surface registration`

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

## ADDED Requirements

### Requirement: File Git operations honour the connection's authorization

The diff projection and mutation-revision query SHALL require read scope, and
the sparse save SHALL require write scope. A connection whose claims name a
project SHALL reach only that project; a connection without a project claim
SHALL reach a project only with admin scope. A terminal path grant SHALL NOT
reach any of the three.

#### Scenario: Read-only connection saves

- **WHEN** a connection with read scope sends a sparse save
- **THEN** the server refuses it

#### Scenario: Another project's claim

- **WHEN** a connection whose claims name one project asks for the diff of a file in another
- **THEN** the server refuses it

### Requirement: Failed diff queries are reported as errors

When the panel's Git query fails, the file panel SHALL keep the Diff view
selectable and SHALL show the query's error in the Diff view with a Try again
action. It SHALL NOT describe the file as untracked because a query failed.
Selecting Diff, Try again, or a later change to the file SHALL query Git again.

#### Scenario: Git query fails

- **WHEN** the Git diff or repository query for an open file fails
- **THEN** Diff stays selectable
- **AND** the Diff view shows the query's error with Try again rather than saying the file is not tracked by Git

#### Scenario: Recovering after a failed query

- **WHEN** the Git query for an open file failed and the file then changes, or the user selects Diff or Try again
- **THEN** the panel queries Git again and sets Diff availability from the new answer

#### Scenario: Recovery finds an untracked file

- **WHEN** a query after a failure answers that the file is not tracked, or that Git is unavailable
- **THEN** Diff is no longer selectable and the panel gives that reason
