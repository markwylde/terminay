# ADR-0199: The file viewer edits only strict UTF-8 and keeps a BOM out of band

Status: accepted
Date: 2026-12-11

## Context

A whole-file text save writes the UTF-8 encoding of the editor's text. The
client decoded files with a non-fatal `TextDecoder`, which strips a leading
byte order mark and replaces malformed sequences with U+FFFD, so saving a
BOM-prefixed file dropped its BOM and saving a Latin-1 file rewrote its
non-ASCII bytes as `EF BF BD` (issue #1033). The server's text/binary
classification inspects only an 8 KiB prefix, so it cannot by itself guarantee
that a file the viewer edits as text round-trips.

## Decision

The file viewer edits a whole file as text only when the whole file decodes
as strict UTF-8 (`fatal: true`, `ignoreBOM: true`). A file the server
classified as text that does not decode is shown in HEX, with its exact
bytes, and is never written back from replacement text.

A leading UTF-8 BOM is not part of the editor text. A whole-file text read
returns the text and whether the file had a BOM; that flag belongs to the
draft the panel builds from the read, and every text save of that draft
(Text and Documentation views alike) sends the BOM followed by the text. The
check after a save compares both the text and the BOM flag it reads back.

Rejected alternatives:

- Keeping U+FEFF in the editor text so `TextEncoder` writes it back unaided:
  editors would show or mangle an invisible character, and deleting it would
  silently change the file's encoding.
- Recording the BOM inside the file gateway: the gateway is rebuilt on
  reconnect and is bypassed by Documentation saves, so the record would be
  lost for a draft that outlives it.
- Probing the disk's first bytes before each save: an extra round trip, and
  it follows an external rewrite rather than the content the draft is based
  on.
- Widening the server's 8 KiB classification sample: it only moves the
  boundary and makes every capability query read more of every file.
- A read-only text view with replacement characters: it shows content that is
  not in the file.

## Consequences

- Every byte a user did not edit round-trips through a whole-file text save,
  and the post-save check detects a save that dropped or added a BOM.
- Editors never see U+FEFF at the top of a file and cannot remove or add a BOM
  by editing text.
- The server stays the first classifier of text and binary; the panel's strict
  decode only narrows a "text" classification to HEX for that panel. Other
  server consumers (search, tasks, diffs) keep the server's classification.
- Supporting another encoding as editable text needs a new decision that
  carries the encoding with the draft the same way.
