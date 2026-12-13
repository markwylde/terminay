## ADDED Requirements

### Requirement: Idle file sessions do not limit saves

A file session without an unsaved draft SHALL NOT cause an open to be refused at the server's file session limit. When the limit is reached, opening a file SHALL end the least recently used session without an unsaved draft, where every operation on a session counts as a use. The open SHALL be refused only when every session holds an unsaved draft. An ended session SHALL be answered `not_found`, as an unknown one is.

#### Scenario: Saving more distinct files than the session limit

- **WHEN** a server that stays up saves more distinct files than its file session limit, one after another
- **THEN** every save succeeds

#### Scenario: Unsaved drafts are never evicted

- **WHEN** the session limit is reached and a new file is opened while some sessions hold unsaved drafts
- **THEN** the server ends the least recently used clean session, and every unsaved draft is kept

#### Scenario: A session in use outlives an idle one

- **WHEN** the session limit is reached and an older clean session was read more recently than a newer clean session
- **THEN** the newer, idle session is the one ended

#### Scenario: Every session holds an unsaved draft

- **WHEN** every file session holds an unsaved draft and another file is opened
- **THEN** the open is refused with the file session limit error and no draft is discarded

#### Scenario: An ended session is not found

- **WHEN** a client sends an operation for a session the server ended
- **THEN** it is answered `not_found`

#### Scenario: A failed Text save leaves no server draft

- **WHEN** a Text save is refused, or fails with an error such as a storage failure
- **THEN** the panel keeps its draft and the server session holds no unsaved draft, so it can be ended when idle

#### Scenario: The Documentation view continues after its session ends

- **WHEN** the Documentation view autosaves a document whose server session was ended, and the reopened session holds no other draft
- **THEN** it opens the file again and the edit is saved through the new session, still checked against the disk state its draft is based on

#### Scenario: The Documentation view never overwrites another draft on reopen

- **WHEN** the Documentation view reopens an ended session and the session it gets holds another client's unsaved draft
- **THEN** its edit is refused and the other draft is kept

### Requirement: A saved file session keeps no file content

After a successful save a file session SHALL NOT retain the bytes it wrote. It SHALL read from disk the next time it needs the file's content.

#### Scenario: Patching after a save

- **WHEN** a session saves a file and a draft patch then needs the whole file
- **THEN** the session reads the file from disk

### Requirement: Releasing a project ends its file sessions

When a project is released on a server, the server SHALL end every file session of that project, including sessions opened in its folders and sessions with unsaved drafts. Afterwards no operation SHALL read or write through those sessions, whether it was already in flight or arrives later. An open of a file in that project that is still resolving when the project is released SHALL NOT create a session. Sessions of other projects SHALL be unaffected.

#### Scenario: Project released with open sessions

- **WHEN** a project with clean, dirty and folder file sessions is released
- **THEN** each of its session ids answers `not_found`, its unsaved drafts are discarded without being written, its sessions no longer count toward the limit, and another project's sessions are unchanged

#### Scenario: Save in flight when the project is released

- **WHEN** a project is released while one of its file sessions is checking the disk before a save
- **THEN** the save fails and the file on disk is unchanged

#### Scenario: Open in flight when the project is released

- **WHEN** a project is released while an open of one of its files is resolving
- **THEN** the open fails and no session is created
