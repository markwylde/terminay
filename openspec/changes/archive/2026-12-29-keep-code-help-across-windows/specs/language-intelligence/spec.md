## MODIFIED Requirements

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
