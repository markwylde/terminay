## Context

A Terminay frame is a 14-byte prefix, a canonical JSON header capped at 64 KB
(`maxHeaderBytes`) and a binary body capped at about 8 MB. `encodeFrame`
throws `header exceeds limit` before anything is sent when the header is too
large. ADR-0179 moved large *query results* into the body; command requests
were left header-only.

Three commands carry a whole document in the payload:

- `files.edit` (`FileViewerClient.editSession`), used by Text-mode save,
  documentation autosave and the server file gateway. Its server handler
  (`ServerFileAdapter.editRequest`) already prefers a non-empty body, as raw
  draft bytes shared with HEX mode.
- `language.document.open` and `language.document.change`
  (`LanguageClient.openDocument` / `changeDocument`). Their server handler
  parses `text` from the payload only.

Every client transport used for these (`TerminayClientFacade` over
`TerminayClient`) implements `commandWithBody`.

Boundaries crossed:

- **Client ↔ server protocol.** Authorization, canonical path resolution and
  session checks are unchanged and run before any text is applied.
- **Desktop bundle ↔ older standalone server (ADR-0047).** A newer Desktop can
  run against an older server. Older servers read a `files.edit` body but not
  a language document body.
- **Server ↔ extension child IPC.** Language documents reach the language
  server through extension IPC frames capped at 256 KiB. That limit is not
  changed here.

## Goals / Non-Goals

**Goals:**

- Any draft that fits the body and frame limits is sent and saved.
- Language documents over the header limit reach the server's language
  session.
- No regression against older servers for documents that worked before.

**Non-Goals:**

- Drafts larger than the frame body limit (about 8 MB). They fail with a
  clear `body exceeds limit` error, as before; the editor is not meant for
  them.
- The 256 KiB extension IPC limit: language documents between about 250 KiB
  and the 2 MiB protocol limit still do not reach the language server, and
  language features degrade quietly for them as the language spec requires.
- `files.create` and `file.save-sparse`, which also carry base64 data in the
  header. They are separate paths and are left for a follow-up issue.

## Decisions

1. **Draft text in the body, metadata in the payload, for `files.edit`.** The
   client encodes the draft as UTF-8 and calls `commandWithBody`; the payload
   keeps `sessionId` and `expectedDraftRevision`. Always use the body, since
   every released server reads it. *Alternative:* raise `maxHeaderBytes`.
   Rejected: it only moves the cliff, and bulk text in a parsed JSON header is
   the wrong shape.
2. **Language text in the body only when it would not fit the header.** The
   client encodes the payload with the text inline, as the header would carry
   it (JSON-escaped), and uses the body only when that is over
   `LANGUAGE_INLINE_PAYLOAD_BYTES` (60 KiB, leaving room for the envelope).
   Every document that worked against an older server still goes inline, and
   text that escapes large (quotes, newlines, control characters) never
   overflows the header.
   *Alternatives:* always use the body (breaks all language features against
   older servers); a server capability in the hello (more plumbing for the
   same outcome, since the threshold already avoids the old failure).
3. **Fallback for a transport without a body.** If the transport has no
   `commandWithBody`, the client sends `text` in the payload. *Alternative:*
   throw. Rejected: small documents work on such a transport today.
4. **Server validation of a language body.** Check `body.byteLength` against
   `MAX_LANGUAGE_DOCUMENT_BYTES` first (`resource`), decode as fatal UTF-8
   (`validation`) keeping a leading byte-order mark so body text equals inline
   text, reject payload `text` together with a body (`validation`).
   Errors are protocol errors, not plain `TypeError`s, so the dispatcher does
   not report them as `internal`. *Alternative:* rebuild `{ ...payload, text }`
   and reuse `parseDocumentText`. Rejected: it decodes before the size check
   and re-encodes to measure.
5. **`files.edit` body stays raw bytes.** The draft is shared with HEX mode,
   so the server does not decode it. It now rejects payload `text` together
   with a body instead of silently preferring the body. *Alternative:* keep
   preferring the body. Rejected: an ambiguous request should fail loudly.
6. **Facade error shape unchanged.** `TerminayClientFacade.commandWithBody`
   keeps throwing the client's error as is, so callers can read its protocol
   `code`. *Alternative:* wrap it in `ClientOperationError` like `command`.
   Rejected: existing body callers (dictation, bots) branch on `error.code`,
   and no renderer code tests for `ClientOperationError`.

7. **Language changes coalesce per document.** While a change is in flight,
   later edits replace one another and only the newest text and revision is
   sent when it settles. The loop clears itself in the same tick it ends, so an
   edit made at that moment starts a new loop, and an open or close drops any
   queued change. A large document therefore costs one request at a
   time, not one per keystroke, and cannot crowd terminal input out of the
   connection's request admission budget. *Alternative:* a time debounce.
   Rejected: it delays every edit, while coalescing adds no delay when the link
   keeps up.

## Risks / Trade-offs

- [A large document's full text is sent per change] → changes coalesce, so at
  most one is in flight per document.
- [`editSession` and the language client now reject with the client's error
  rather than `ClientOperationError`] → the message is the same and the
  protocol `code` is now readable; no caller tests `instanceof` on them.

## Migration Plan

No migration. Older servers keep handling small language documents and every
`files.edit`; current servers handle both forms. Rollback is a plain revert.

## Open Questions

None.
