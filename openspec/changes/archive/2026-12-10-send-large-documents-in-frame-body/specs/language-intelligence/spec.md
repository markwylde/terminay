## ADDED Requirements

### Requirement: Large document text travels in the command body

A client SHALL send a document's text for open and change in the command frame
body, as UTF-8, when the JSON payload with the text inline would encode larger
than 60 KiB, with the project, path, revision and language in the JSON
payload. Text whose payload fits SHALL be sent as `text` in the payload. The frame header limit SHALL never bound the size of a
document the client can send to its language session.

#### Scenario: Opening a document larger than the header limit

- **WHEN** a user opens a 70 KB source file served by a language server
- **THEN** the open command carries the text in its body and the server
  passes the full document to the language session

#### Scenario: Changing a large document

- **WHEN** a user edits a document larger than 64 KB
- **THEN** each change command carries the full text in its body at the new
  revision

#### Scenario: Text that is small but escapes large

- **WHEN** a 30 KB document is mostly quotes, newlines and control characters,
  so its escaped JSON is larger than 64 KB
- **THEN** the command carries the text in its body

#### Scenario: Rapid edits to a large document

- **WHEN** a user types several characters while a change command for the
  document is still in flight
- **THEN** the client sends one further change with the newest text and
  revision when the in-flight one settles, not one per keystroke

#### Scenario: Re-opening a document while a change is queued

- **WHEN** a document is opened again while an older change for it is still
  waiting to be sent
- **THEN** the older change is dropped and never follows the new open

#### Scenario: A small document

- **WHEN** a user opens a 2 KB source file
- **THEN** the open command carries the text as `text` in its payload and has
  no body

### Requirement: The server validates body-carried document text

The server SHALL take a document command's text from its body when the body is
not empty and from the payload's `text` otherwise. It SHALL check the body's
byte length against the language document size limit before decoding it, and
SHALL decode it as fatal UTF-8. It SHALL reject, before the language session
is changed, a command whose text is in both places, a body that is not valid
UTF-8 (`validation`), and a body over the size limit (`resource`).

#### Scenario: Text in both payload and body

- **WHEN** a document command carries `text` in its payload and a non-empty
  body
- **THEN** the server rejects it with a `validation` error and the language
  session is not changed

#### Scenario: Body that is not UTF-8

- **WHEN** a document command body is not valid UTF-8
- **THEN** the server rejects it with a `validation` error and the language
  session is not changed

#### Scenario: A body that starts with a byte-order mark

- **WHEN** a body-carried document starts with U+FEFF
- **THEN** the language session receives the text with the mark kept, exactly
  as it would from inline `text`

#### Scenario: Body over the language document limit

- **WHEN** a document command body is larger than 2 MiB
- **THEN** the server rejects it with a `resource` error without decoding it

#### Scenario: Text only in the payload

- **WHEN** a document command has no body and carries `text` in its payload
- **THEN** the server passes that text to the language session
