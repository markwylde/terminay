## ADDED Requirements

### Requirement: Saving through a symbolic link keeps the link

A save of a file opened through a symbolic link SHALL write the content to the link's canonical target inside the authorized root and SHALL leave the link, and every link in a chain of links, in place. The atomic temporary file SHALL replace the target, never the link. Opening a path whose link is dangling, or whose target lies outside the authorized root, SHALL fail and SHALL leave the link unchanged.

#### Scenario: Save through a symlink into another folder of the project

- **WHEN** a user saves a file opened at a path that is a symbolic link to a file in another folder of the same project
- **THEN** the target file holds the saved content
- **AND** the opened path is still a symbolic link with the same link text, and no temporary file is left beside it

#### Scenario: Dangling symlink

- **WHEN** a user opens a path that is a symbolic link whose target does not exist
- **THEN** the open fails and the link remains a symbolic link

#### Scenario: Symlink out of the project

- **WHEN** a user opens a path that is a symbolic link to a file outside the authorized root
- **THEN** the open fails, the link remains a symbolic link, and the outside file is unchanged

## MODIFIED Requirements

### Requirement: Server-owned file authority

Terminay Server SHALL own file identity, metadata, reads, saves, watches, preview sources, draft coordination, and Git diff generation. Clients SHALL render the appropriate responsive viewer through the application protocol and SHALL NOT access the filesystem directly. The Desktop host SHALL NOT offer a renderer any channel that reads, writes, watches, or diffs a file by path.

#### Scenario: Client renders through the protocol

- **WHEN** any Terminay client displays file content
- **THEN** it obtains identity, metadata, content ranges, and diffs from the server through the application protocol
- **AND** it performs no direct filesystem access of its own

#### Scenario: Local and remote clients share one contract

- **WHEN** a local desktop client and a remote browser client open the same file
- **THEN** both use the same server file contract

#### Scenario: Desktop host offers no direct file channel

- **WHEN** Terminay Desktop registers its main-process IPC handlers
- **THEN** none of them reads, writes, watches, or diffs a file by a renderer-supplied path
