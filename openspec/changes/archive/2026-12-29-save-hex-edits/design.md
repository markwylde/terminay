## Context

The HEX editor generates a base64 binary payload from the shared panel draft. The renderer file gateway currently rejects it. The server already accepts raw draft bytes in the body of `files.edit` and commits them through `files.save`.

## Decisions

- Extend the shared client edit method to accept bytes alongside text. The gateway decodes the HEX draft and submits the bytes in the existing command body. The server checks the existing project and session authority and enforces the negotiated size limits. The header contains session and revision metadata. A text-only transport reports that it cannot send a binary edit.
- Open a clean session, pin the edit to the revision returned by open, and pin save and failed-save cleanup to the revision returned by edit. Retry an evicted session once with the same checks. The server rechecks a cleanup's expected draft revision after its disk stat, before dropping anything. This protects a peer's edit even if it arrives during cleanup. The save still declares the panel's expected disk state.
- The panel compares the saved bytes and advances its draft base only after a successful save. Its existing failure and conflict handling preserves local edits.
- When a whole text draft is shown or edited in HEX, encode it with the UTF-8 BOM held by the panel. Use the same byte projection for the initial view, for a view switch, and for converting a text draft to bytes on its first HEX edit. This keeps the displayed offsets, unchanged bytes, and saved payload aligned. Returning to Text takes the BOM state from the current draft bytes and retains the bytes until the user edits text.
- Use the existing full-draft route for in-memory HEX edits. The sparse editor already has a separate bounded save path for large files.

## Risks

Accidental UTF-8 conversion can silently corrupt bytes. Exercise a real embedded server with null and invalid UTF-8 bytes, read back the saved file, and verify an external rewrite is rejected. Cover the header size boundary and refusal on a text-only transport at the client layer. Exercise a peer edit during save and verify the live session retains it, and cover the panel save and BOM offsets using the Docker Electron suite. The negotiated body limit continues to reject an oversized full draft without committing it.
