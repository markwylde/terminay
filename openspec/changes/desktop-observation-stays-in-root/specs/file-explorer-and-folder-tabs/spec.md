## ADDED Requirements

### Requirement: Observation targets stay inside the observed root

On every server host, embedded in Terminay Desktop or standalone, a file watch
or folder-size request SHALL resolve its target through the canonical resolver
of the project, or of the linked folder the request names, before any
filesystem call on that target. A target that resolves outside that root,
including through a symlink anywhere in its path, SHALL NOT be read, listed or
watched: its watch start SHALL be answered and reported `unavailable`, and its
folder-size job SHALL end `failed`.

#### Scenario: Folder size of a symlink out of the project

- **WHEN** a project contains `link` pointing at a directory outside the project
  and a client asks for the folder size of `link`
- **THEN** the folder-size job ends `failed`
- **AND** no file or directory outside the project is counted

#### Scenario: Watching a symlink out of the project

- **WHEN** a project contains `link` pointing at a directory outside the project
  and a client starts a watch on `link`
- **THEN** the watch is reported `unavailable`
- **AND** no change to a file outside the project is published to any client

#### Scenario: A path through an escaping symlink

- **WHEN** a client asks for the folder size of, or watches, `link/sub` where
  `link` points outside the project
- **THEN** the request is refused as for `link` itself

#### Scenario: Escaping symlink in a linked folder

- **WHEN** a linked folder contains a symlink pointing outside that folder's
  root and a client names the folder and that symlink in a folder-size request
- **THEN** the folder-size job ends `failed`

#### Scenario: Symlink to a directory inside the project

- **WHEN** a project contains a symlink to one of its own directories and a
  client asks for that symlink's folder size
- **THEN** the server sizes the directory the link resolves to

### Requirement: Folder-size jobs are bounded on every host

A `files.folder-size` job SHALL NOT follow a symlink it meets beneath its
target, SHALL size a file target as that one file, and SHALL end `failed` once
it has listed more directories than the server's folder-size directory cap.
The cap SHALL be the same on every server host.

#### Scenario: Folder size over the directory cap

- **WHEN** a folder-size job lists more directories than the server's
  folder-size directory cap
- **THEN** the traversal stops and the job ends `failed`

#### Scenario: Symlink beneath the sized folder

- **WHEN** a sized folder contains a symlink
- **THEN** the job neither descends into nor counts the link's target

#### Scenario: Folder size of a file

- **WHEN** a client asks for the folder size of a file inside the project
- **THEN** the job completes with one file, no directories, and that file's
  size
