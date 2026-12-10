# ADR-0193: File-sized text in a command travels in the body

Status: accepted
Date: 2026-12-10

## Context

A frame's JSON header is capped at 64 KB. `files.edit` and the language
document open and change commands carried a whole document in the command
payload, which is the header, so editing a file over about 64 KB failed on the
client with `header exceeds limit` and the draft could not be saved (issue
#1024). ADR-0179 moved large query results into the body and noted that
commands stayed header-only. ADR-0047 lets a newer Desktop connect to an older
standalone server, so the request shape must not break what already worked.

## Decision

1. A command that sends a file's contents, an editor draft or a language
   document carries that text in the frame body whenever it could exceed the
   header limit. The JSON payload carries only identity and revision metadata.
   Where older servers cannot read the body, the client keeps text in the
   payload whenever its escaped JSON fits the header, and uses the body only
   when it would not.
2. The server bounds such a body with the operation's own limit before
   decoding it, decodes text bodies as fatal UTF-8 (a draft shared with binary
   editing stays raw bytes), and rejects a command that carries the text in
   both the payload and the body. Failures are `validation` or `resource`
   protocol errors.
3. A client whose transport cannot send a command body may send the text in
   the payload, and the server accepts that form.

## Alternatives considered

- **Raise the header limit.** Moves the cliff and keeps bulk text in a parsed
  JSON header.
- **Negotiate a capability for body-carried commands.** Works, but a size
  threshold gives the same compatibility without new hello plumbing.
- **Split text across several frames.** Unnecessary below the 8 MB body limit;
  a future need for larger payloads should use a binary transfer.

## Consequences

- The header limit no longer caps the size of a file a user can edit, or a
  document sent to the language service. The body limit (about 8 MB) and the
  operation's own limit do.
- New commands that carry file-sized text follow this shape from the start.
- `files.create` and `file.save-sparse` still carry base64 in the header and
  should move to the body under this decision.
