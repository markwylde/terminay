## ADDED Requirements

### Requirement: A draft edit carries its text in the command body

A client SHALL send a file session draft edit with the draft bytes in the
command frame body and only the session identity and expected draft revision
in the JSON payload, so that the frame header limit never bounds the size of a
file a user can edit and save. The server SHALL take the draft from the body
as raw bytes. A draft whose frame fits the connection's body and frame limits
SHALL reach the server whatever its size relative to the header limit.

#### Scenario: Saving a text file larger than the header limit

- **WHEN** a user edits a 70 KB text file and saves it
- **THEN** the edit is sent with the draft in the command body, the server
  applies it, and the save writes the edited text to disk

#### Scenario: Multi-byte text across the header limit

- **WHEN** a draft of more than 64 KB contains multi-byte UTF-8 characters
- **THEN** the bytes written on save equal the draft's UTF-8 encoding

#### Scenario: Clearing a file

- **WHEN** a user deletes all of a file's text and saves
- **THEN** the edit is sent with an empty body and no payload text, and the
  server applies an empty draft

### Requirement: A draft edit names its text once

The server SHALL reject a `files.edit` command that carries `text` in its
payload and a non-empty body, without changing the draft.

#### Scenario: Text in both payload and body

- **WHEN** a `files.edit` command carries `text` in its payload and a
  non-empty body
- **THEN** the server rejects it with a `validation` error and the draft is
  unchanged

#### Scenario: A stale large edit

- **WHEN** a body-carried edit names a draft revision older than the server's
- **THEN** the server returns a conflict and does not overwrite the newer draft
