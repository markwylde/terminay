## Why

Closing a source file in one window can interrupt hover and completion in another window where the same file is still open. The shared language session currently closes the document as soon as any connection sends a close.

## What Changes

- Track each connection that holds a document in the shared language session.
- Keep the document open until its final holder closes it or disconnects.
- Exercise the close and disconnect paths through the server's language operations.

## Capabilities

### Modified Capabilities

- `language-intelligence` defines how an open document is shared and released across connections.

## Impact

The server-core language adapter, session manager, and connection teardown participate in document ownership. Existing language command payloads carry all document data the server needs.
