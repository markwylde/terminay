## Why

Editing and saving a text file larger than about 64 KB fails: the edit is
rejected on the client with `header exceeds limit` and never reaches the
server, so the user's draft cannot be saved (issue #1024). Documentation
autosave loses edits the same way, and the language server never sees a large
document, so completion, hover and diagnostics stop working for it.

The cause is that `files.edit` and the language `document.open` /
`document.change` commands carry the whole document in the JSON command
payload, which is the frame header, and the header is capped at 64 KB. The
frame body (about 8 MB) is the place for bulk data, and the `files.edit`
server handler already reads a body.

## What Changes

- `FileViewerClient.editSession` sends the draft as UTF-8 in the command
  frame body and leaves `text` out of the payload. Text-mode save,
  documentation autosave and the server file gateway all edit through it.
  Every released server already reads a `files.edit` body.
- `LanguageClient.openDocument` and `changeDocument` send document text in
  the command frame body when its escaped JSON would not fit the header;
  anything that fits stays in the payload, so a newer Desktop keeps working
  with an older standalone server (ADR-0047) for every document that worked
  before.
- The language gateway coalesces change commands per document, so typing in
  a large file sends one change at a time rather than one per keystroke.
- The server's language adapter reads document text from a non-empty body:
  it checks the body against the 2 MiB language document limit before
  decoding, decodes it as fatal UTF-8, and answers a malformed or oversized
  body with a `validation` or `resource` error rather than `internal`.
- The server rejects a `files.edit` or language document command that carries
  text both in its payload and in its body.
- Regression tests drive a real `TerminayClient` through the frame encoder
  with a 70 KB document, and a started standalone server saves a 70 KB edit to
  disk (ADR-0192).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: a draft edit of any size up to the frame body limit reaches
  the server, carried in the command body.
- `language-intelligence`: large document text for open and change travels in
  the command body and is validated by the server.
- `server-runtime-and-protocol`: file-sized text in a command travels in the
  frame body, never in the header.

## Impact

- `packages/client-core/src/fileViewer.ts` (`editSession`)
- `packages/client-core/src/language.ts` (`openDocument`, `changeDocument`,
  `LanguageTransport`)
- `src/services/fileViewer/languageGateway.ts` (change coalescing)
- `packages/protocol/src/language.ts` (inline threshold constant; text parsing
  from a body)
- `packages/server-core/src/languageService/adapter.ts` and
  `packages/server-core/src/fileService/adapter.ts`
- Tests in `packages/client-core/test/`, `packages/server-core/test/` and
  `apps/terminay-server/test/`.
- No new capability or wire-format change.
