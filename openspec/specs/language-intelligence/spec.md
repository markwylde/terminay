# language-intelligence Specification

## Purpose
Terminay computes diagnostics, completion, hover, and definition for a project's files on the Terminay Server that owns them, from language servers contributed by extensions, behind a small core-owned protocol surface that keeps the Language Server Protocol off the application protocol and out of the client.

## Requirements

### Requirement: Language sessions are per project and language, shared and idle-reaped

The server SHALL share one session per project id and language server id across clients. Sessions SHALL start on first request, stop after bounded idle time without open documents or requests, and report `starting`, `ready`, or `unavailable`. The server SHALL cap concurrent sessions and return typed unavailable at capacity. A committed change to the canonical project root SHALL stop that project's sessions. The next language request SHALL start a session at the current root.

#### Scenario: Two clients open the same project

- **WHEN** two clients request language features for files in one project and language
- **THEN** both are served by the same language session rather than one session each

#### Scenario: Idle session

- **WHEN** a session has no open documents and receives no request for the bounded idle period
- **THEN** the session is shut down and its language server process exits

#### Scenario: Session cap reached

- **WHEN** a request would start a session beyond the server's concurrent session cap
- **THEN** the request returns a typed unavailable outcome and no session is started

#### Scenario: Project root changes while language help is active

- **WHEN** a different canonical root is committed for a project with a live language session
- **THEN** the previous session is stopped and the next language request starts a session in the new root
- **AND** other projects keep their own sessions

#### Scenario: Project root is unchanged

- **WHEN** a root edit is refused before committing or resolves to the current canonical root
- **THEN** the project keeps its language sessions

### Requirement: Bounded core-owned language protocol surface

Terminay Server core SHALL own the language surface. `language.capabilities`, `language.completion`, `language.hover`, and `language.definition` SHALL be read-scoped queries with deadlines, and `language.diagnostics` SHALL be an event on the revisioned workspace journal. Request payloads SHALL carry a project id, a project-relative path, a document revision, and where the operation needs one, a position. Results SHALL carry the revision they were computed against and SHALL be bounded by a per-operation byte and item cap, marked with `isTruncated` when the cap truncates them. Language Server Protocol JSON-RPC and editor worker protocols SHALL NOT cross the application protocol.

#### Scenario: Completion query

- **WHEN** a client issues `language.completion` with a project id, project-relative path, revision, and position
- **THEN** the result carries that revision and is capped by bytes and items, with `isTruncated` set when it was truncated

#### Scenario: Raw language protocol traffic

- **WHEN** a language server produces Language Server Protocol JSON-RPC or editor worker messages
- **THEN** they stay on the server side and only bounded core-owned DTOs cross the application protocol

### Requirement: Document text comes from the editor, project state from disk

Clients SHALL send full text and a revision on open and change. Requests and results SHALL carry that revision. Clients SHALL discard stale results. The session SHALL read other files from disk and receive disk changes from the watch registry.

Each connection SHALL hold one reference per document it opens or changes successfully. Close SHALL release the sender's reference. Disconnect SHALL release all the connection's references. The final release SHALL close the shared document.

#### Scenario: Document changes while a query is in flight

- **WHEN** a result arrives for a revision older than the client's current document revision
- **THEN** the client drops the result and does not apply it to the editor

#### Scenario: A sibling file changes on disk

- **WHEN** a project file the editor has not opened changes on disk
- **THEN** the watch registry informs the language session so subsequent results reflect the change

#### Scenario: Two connections open the same document

- **WHEN** two connections open the same project document and one closes it
- **THEN** the other connection continues to receive language help without editing or reopening the document, and the language server closes the document when the final holder closes it

#### Scenario: Repeated opens and closes

- **WHEN** a connection opens the same document repeatedly or sends a close for a document it does not hold
- **THEN** it holds at most one open reference, and a close releases only a reference held by the sending connection

#### Scenario: Connection disconnects

- **WHEN** a connection disconnects with open documents or document updates in flight
- **THEN** all its open references are released, documents held by other connections remain open, and documents with no remaining holder close and no longer keep the session from going idle

#### Scenario: An edit needs to open a document

- **WHEN** a connection successfully supplies a document's full text in a change command
- **THEN** it holds an open reference to the document, including when the change opens it in the language session

### Requirement: Every language path is resolved by the canonical project resolver

The server SHALL resolve every path in a language payload through the canonical project resolver for the named project. An absolute path, or a path that escapes the project root, SHALL be rejected. A definition result SHALL name its target as a project-relative path and SHALL NOT expose a host filesystem path.

#### Scenario: Escaping path

- **WHEN** a language request names an absolute path or one that escapes the project root
- **THEN** the request is rejected and no language session is consulted

#### Scenario: Definition target

- **WHEN** a definition resolves to another file of the project
- **THEN** the result names it as a project-relative path and carries no host filesystem path

### Requirement: Diagnostics are pushed and other features are pulled

The session SHALL publish diagnostics as a `language.diagnostics` event per file on the workspace journal, debounced on the server so a burst of language server output becomes one event per file. Completion, hover, and definition SHALL be queries, debounced by the client, and a query superseded by a newer one SHALL be cancelled.

#### Scenario: Burst of diagnostics

- **WHEN** a language server publishes diagnostics for one file repeatedly within the debounce window
- **THEN** one `language.diagnostics` event for that file is written to the journal

#### Scenario: Superseded completion

- **WHEN** the client issues a completion query while an earlier one for the same document is in flight
- **THEN** the earlier query is cancelled and its result is not applied

### Requirement: A file is served by the language server whose selector matches it

For a given project file, the server SHALL select the contributed language server whose file selector matches it. When no contributed language server matches, `language.capabilities` SHALL report that no provider serves the file, the editor SHALL remain a highlighting and editing surface for it, and no error SHALL be surfaced to the user.

#### Scenario: Matching selector

- **WHEN** a file matches a contributed language server's selector
- **THEN** language requests for that file are served by that language server's session

#### Scenario: No provider for a file

- **WHEN** no contributed language server's selector matches the file
- **THEN** `language.capabilities` reports no provider, the editor stays highlighting-only, and no error is surfaced

### Requirement: Session failure degrades quietly

When a language server or its extension crashes, or a session fails to start or becomes unhealthy, in-flight and subsequent language requests for that session SHALL return a typed unavailable outcome. The editor SHALL degrade to highlighting and editing. The client SHALL NOT retry an unavailable session in a tight loop.

#### Scenario: Language server crashes

- **WHEN** a running language server exits unexpectedly
- **THEN** requests for its session return a typed unavailable outcome and the editor degrades to highlighting and editing

#### Scenario: Client sees unavailable

- **WHEN** a client receives a typed unavailable outcome
- **THEN** it does not immediately reissue the request in a retry loop

### Requirement: The client computes no language intelligence

Diagnostics, completion, hover, and definition SHALL be computed on the Terminay Server that owns the project, or not at all. A client SHALL NOT run a language service, a language worker, or a semantic analyser of its own to produce them.

#### Scenario: Feature with no server provider

- **WHEN** no language session can serve a file
- **THEN** the feature is absent rather than computed locally by the client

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
