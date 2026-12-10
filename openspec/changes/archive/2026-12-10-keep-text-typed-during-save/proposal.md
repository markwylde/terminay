## Why

Text typed while a save is in flight is silently thrown away. On a remote server a save takes several round trips; a user who presses Cmd+S and keeps typing sees the editor snap back to the text that was saved, and the panel reports the file clean, so nothing warns them the newer text is gone (issue #1026). The Document view's autosave does the same to text typed while its save is in flight.

Technically, each save path ends by setting the draft's base and current text to the saved text, clearing dirty state, and replacing `fileInfo`. The new `fileInfo` re-runs the panel's content load, which reads the file back from disk and writes it into the editor with no check that the draft has not moved on since.

## What Changes

- When a save completes, the saved text becomes the draft's base, and the panel is clean only if the current draft still equals what was saved. Text typed during the save stays in the editor and stays unsaved. This applies to the whole-file save (Text view), the Document view's manual save, and the Document autosave.
- The panel's own save no longer re-reads the file into the editor afterwards: the editor already holds that content. (The save's existing read-back check that the disk holds what was sent stays.)
- A content load whose read began before the draft changed is dropped rather than written over the newer draft.
- Because a panel can now stay dirty after its own save, every write the panel makes is remembered in the bounded history of its own writes, so a late or repeated watch event for it is never taken for an external change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: "Save dispatch and semantics" clears dirty state only when the draft still matches the saved content; a new requirement, "Edits made while a save is in flight are kept", says completing a save never replaces the editor's content.
- `documentation-sidebar-and-editor`: "Save serialization" adds that a completed autosave never puts the editor back to the text it saved, and "Autosave status reporting" clears dirty state only when the document still equals what was saved.

## Impact

- `src/components/file-viewer/FilePanel.tsx` (`saveCurrentFile`, `saveDocumentationDraft`, the Document autosave session's `save`, the content-load effect).
- `src/services/fileViewer/draftBuffer.ts` gains `markSaved(payload)`, which moves the base without touching the current draft, and `getRevision()`, a counter of draft changes.
- `scripts/file-viewer-draft.test.mjs` (unit, now also run by `npm run smoke`), `e2e/file-viewer-save-typing.spec.ts` and `e2e/support/held-server-command.ts` (end to end).
- No protocol, server, preload or UI change. The large-file sparse save (Performant engine) is not changed here; HEX saves are refused by the server file gateway today, so no HEX behaviour is specified.
