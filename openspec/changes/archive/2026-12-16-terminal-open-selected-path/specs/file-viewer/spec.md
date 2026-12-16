## ADDED Requirements

### Requirement: Terminal-path read grants

A terminal-path read grant SHALL name exactly one canonical regular file and SHALL be bound to the server, the project, the client and the connection it was issued to. The server SHALL issue a connection at most one grant per project and canonical path, returning the existing grant when asked again, and SHALL hold a bounded number of grants per connection, evicting the oldest.

#### Scenario: Asking twice for the same file

- **WHEN** a connection opens the same outside file twice
- **THEN** the server returns the same grant

#### Scenario: Grant from another connection

- **WHEN** a request presents a grant issued to another connection, project or server
- **THEN** the server rejects it

### Requirement: Releasing terminal-path read grants

The server SHALL release a grant when its connection asks, when the connection closes, when the project closes, and when the terminal that issued it moves to another project.

#### Scenario: Connection closes

- **WHEN** the connection that holds grants closes
- **THEN** its grants are released and no other connection can use them

### Requirement: Reads a grant allows

Each operation made with a grant SHALL re-canonicalise the granted path and SHALL be rejected unless it still resolves to the same canonical regular file. A grant SHALL be accepted only by preview metadata, content capability, content range, text, HEX, preview and text-index reads of its own file. Grant reads SHALL work in a project without a root folder.

#### Scenario: Granted file replaced by a symlink

- **WHEN** the granted path is replaced by a symlink to another file after the grant was issued
- **THEN** the next read with the grant is rejected

#### Scenario: Grant in a rootless project

- **WHEN** a terminal in a project with no root folder opens an outside file
- **THEN** the grant's reads succeed

### Requirement: Operations that refuse a grant

Every file operation other than the reads a grant allows SHALL reject a request that carries a grant. That includes saves, edit sessions, sparse saves, listing, search, folder size, tasks, create, rename, delete, Git diff, mutation revision, watches, language intelligence, documentation and MDX. A request that carries both a grant and a folder SHALL be rejected.

#### Scenario: Write with a grant

- **WHEN** a client presents a grant to a save, edit session, sparse save, rename, delete or create operation
- **THEN** the server rejects it and changes nothing

#### Scenario: Neighbouring file through a grant

- **WHEN** a client presents a grant with a path other than the granted file, or to list, search or size its directory
- **THEN** the server rejects it

### Requirement: Read-only file tabs

A file tab opened through a grant SHALL be read-only in every view: Text, Performant text and HEX SHALL accept no edits, and no save SHALL be offered or registered. The tab SHALL say it is read-only and show the file's full canonical path, truncated from the start so the file name stays visible. When its grant is no longer valid the tab SHALL show the shared load-failure state.

#### Scenario: Editing a granted file

- **WHEN** a user types in the Text, Performant text or HEX view of a grant tab, or presses the save shortcut
- **THEN** nothing is edited or saved

#### Scenario: Grant lost while open

- **WHEN** the connection that holds a tab's grant reconnects or the grant is evicted
- **THEN** the tab shows the shared load-failure state

### Requirement: Grant tab presentation

A grant tab SHALL NOT offer Diff or the Documentation, task and live MDX presentations, and SHALL open a Markdown or MDX file in Preview. It SHALL NOT watch the file or start language intelligence. Previews SHALL load only the granted file's content through the server, SHALL NOT fall back to a client `file://` URL, and links in a Markdown preview SHALL NOT open sibling files.

#### Scenario: Previewing a granted image

- **WHEN** a grant tab shows an image outside the project
- **THEN** the image preview is shown with no edit or save action

#### Scenario: Granted Markdown

- **WHEN** a grant tab opens a Markdown file
- **THEN** it opens in Preview and offers no Documentation editor

## MODIFIED Requirements

### Requirement: Path validation against project scope

The server SHALL validate the path against the canonical root of the project the request names and the final canonical filesystem scope before performing any file operation. It SHALL NOT resolve the project by searching open project roots, so a project nested inside another, or two projects sharing one root, never change which project validates the path. A project whose canonical root is the filesystem root (`/`) SHALL contain every path. The only file outside that scope a client can reach is the one named by a terminal-path read grant, and only through the read operations that grant allows.

#### Scenario: Path outside the project scope

- **WHEN** a client requests a path that resolves outside the exact project's canonical scope
- **THEN** the request is rejected

#### Scenario: A file in a project nested inside another

- **WHEN** a file lies under the canonical root of a project that is itself inside another open project's canonical root, and the request names the nested project
- **THEN** the request resolves to the nested project and is not rejected as outside the connected project

#### Scenario: A request naming the enclosing project

- **WHEN** a file lies inside a nested open project's canonical root and the request names the enclosing project, whose root also contains the file
- **THEN** the request resolves against the enclosing project's root

#### Scenario: A project whose root is the filesystem root

- **WHEN** a project's canonical root is `/` and a client requests a file beneath it
- **THEN** the request resolves to that project

#### Scenario: A path contained by no project

- **WHEN** a client requests a canonical path that lies under no open project's root
- **THEN** the request is rejected

### Requirement: File security boundaries

Filesystem operations SHALL use canonical server-side path validation at the final operation boundary. Symlinks, worktrees, case rules, deleted roots, and replacements SHALL be revalidated rather than trusted from an earlier client response. Preview rendering SHALL be sandboxed. Markdown, image, PDF, and text previews SHALL NOT execute file-provided script. An HTML preview SHALL execute file-provided script only inside an opaque-origin frame that has no Terminay authority and no network access. File contents and paths SHALL never pass through the hosted signaling service. Protocol responses SHALL be bounded and SHALL reveal no data outside the authorized project scope, except the content and metadata of a file named by a terminal-path read grant held by the requesting connection. Save, reload, delete-related, and conflict actions SHALL reject stale or cross-server identities.

#### Scenario: Revalidation at the operation boundary

- **WHEN** a client submits a path validated by an earlier response
- **THEN** the server revalidates symlinks, worktrees, case rules, deleted roots, and replacements at the final operation boundary

#### Scenario: Script in previewed content

- **WHEN** a Markdown, image, PDF, or text preview contains script
- **THEN** the sandboxed preview does not execute it

#### Scenario: Script in an HTML preview

- **WHEN** an HTML preview contains script
- **THEN** the script runs only inside the opaque-origin frame
- **AND** it has no Terminay authority and no network access

#### Scenario: Remote client file transfer

- **WHEN** a remote client reads or writes file content
- **THEN** the contents and paths do not pass through the hosted signaling service

#### Scenario: Stale or cross-server action

- **WHEN** a save, reload, delete-related, or conflict action names a stale or cross-server identity
- **THEN** it is rejected
