## ADDED Requirements

### Requirement: Save checks the disk it replaces

A full save SHALL carry the disk state its draft is based on. Before writing, the server SHALL read the file's current disk state. When that state differs from the declared base, or from the session's recorded disk state when no base is declared, the save SHALL write nothing, SHALL keep the draft, SHALL mark the session conflicted, and SHALL fail with `save_precondition`. When the state cannot be read, the save SHALL write nothing and SHALL keep the draft.

#### Scenario: Save after an external rewrite the server has not yet observed

- **WHEN** a file open with local edits is rewritten on disk by another program, and the user saves before any watch event for that rewrite reaches the server
- **THEN** the save fails with `save_precondition` and the file keeps the other program's content
- **AND** the session keeps the draft and reports a conflict

#### Scenario: Save after an external rewrite that keeps the file's size

- **WHEN** a file open with local edits is rewritten on disk with content of the same size and a new modification time, and the user saves
- **THEN** the save fails with `save_precondition` and the file keeps the rewritten content

#### Scenario: First save after a rewrite the client did not see

- **WHEN** a client read a file, the file is rewritten on disk, and the client then opens a server session and saves with the disk state it read as the base
- **THEN** the save fails with `save_precondition` and the file keeps the rewritten content

#### Scenario: Refused save shows the conflict banner

- **WHEN** the server refuses a Text, HEX or Document save with `save_precondition`
- **THEN** the panel keeps the draft and shows the conflict banner with Reload from disk and Keep local edits

#### Scenario: Consecutive saves from one session

- **WHEN** a user saves a file, edits it again, and saves again with no other writer
- **THEN** both saves succeed

#### Scenario: Save after keeping local edits

- **WHEN** a save failed with `save_precondition`, the user chooses Keep local edits, and the file does not change again
- **THEN** the next save succeeds and writes the local draft

#### Scenario: Another rewrite after keeping local edits

- **WHEN** the user chose Keep local edits and the file is rewritten again before the next save
- **THEN** that save fails with `save_precondition`

#### Scenario: Disk state cannot be read

- **WHEN** a save cannot read the file's current disk state
- **THEN** nothing is written, the draft is kept, and the panel reports the failure without showing the conflict banner

#### Scenario: Overlapping saves

- **WHEN** two saves of one file session overlap
- **THEN** they run one after the other and neither is refused as an external change

#### Scenario: Replacement with the same size and modification time

- **WHEN** a host that supplies file identity reports that the file was replaced by another with the same size and modification time, and the save declares the replaced file's state as its base
- **THEN** the save fails with `save_precondition` and nothing is written

#### Scenario: Disk state lost

- **WHEN** a session's watch found its file gone and the file then reappears with other content
- **THEN** a save that declares no base fails with `save_precondition` and nothing is written

#### Scenario: Edit during a save

- **WHEN** a newer draft is applied while a save is writing an older one
- **THEN** after the save the session stays dirty with the newer draft

### Requirement: File sessions record their disk state

The server's file session SHALL record the disk state it last read or wrote — size, modification time, and the host's file identity where the host supplies one — when it opens, reloads, or observes a change to a file and after each of its own saves.

#### Scenario: Own save becomes the recorded state

- **WHEN** a session saves a file
- **THEN** its recorded disk state is the state the save left on disk, so neither its next save nor the watch event of that save counts as an external change

### Requirement: Server watches drive open file sessions

A server watch event for an open file's path SHALL make the server's file session read the file's disk state again, and a state that differs from the session's recorded state SHALL be applied to the session as an external change. A watch event caused by the session's own save SHALL NOT be applied as an external change. An event SHALL reach only sessions of the same server, project and folder.

#### Scenario: Watch event for a rewritten dirty file

- **WHEN** the server observes a watch event for the path of an open file session with local edits whose file was rewritten
- **THEN** the session's disk revision advances and the session reports a conflict

#### Scenario: Watch event for a rewritten clean file

- **WHEN** the server observes a watch event for the path of an open clean file session whose file was rewritten
- **THEN** the session's disk revision advances and it reports no conflict

#### Scenario: Own save is not an external change

- **WHEN** the server observes the watch event that a session's own save caused
- **THEN** the session's disk revision and conflict state are unchanged by that event

#### Scenario: Stale restat overtaken by a save

- **WHEN** a watch-driven restat resolves after a save that started later has recorded its own state
- **THEN** the older restat changes nothing

#### Scenario: File opened through another path

- **WHEN** one file session was opened through two paths, such as a symlink and its target, and a watch event names either path
- **THEN** that session reads its disk state again

#### Scenario: Same path in another folder

- **WHEN** the server observes a watch event for a path in one folder of a project
- **THEN** a session for a different file open at the same relative path in another folder, or at the project root, is unchanged
