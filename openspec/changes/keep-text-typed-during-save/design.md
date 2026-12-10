## Context

`FilePanel` keeps the draft in `draftBufferRef` (a base text or bytes plus the current draft) and mirrors it into React state (`draftText`, `isDirty`). Three save paths end the same way after their awaits: `saveCurrentFile` (whole-file save from the Text view), `saveDocumentationDraft` (Document, explicit save) and the Document autosave session's `save`. Each sets base and current to the saved content (or, in Document, only clears dirty state) and calls `setFileInfo(nextInfo)`. The content-load effect depends on `fileInfo`, so every save re-reads the file and calls `setDraftText(text)` and `draftBufferRef.current.replaceText(text)`. The Monaco view and the rich Document editor both apply an outside `text`/`markdown` prop that differs from what they hold, so the read replaces whatever the user typed after the save started.

This change stays inside the renderer's panel state. It crosses no security or architectural boundary: the server-owned file session, its revisions and the preload API are unchanged, and the server stays authoritative for what is on disk.

## Goals / Non-Goals

**Goals:**
- Text entered while any of the three saves is in flight remains in the editor and in the draft, and the panel stays dirty while the draft differs from what was saved.
- A save that completes with nothing typed since still leaves the panel clean, with the saved content as its base.
- A panel that stays dirty after its own save does not mistake that save's watch events for an external change.

**Non-Goals:**
- The Performant engine's sparse save for large files. It keeps its own edit maps and does not go through the content load; it is left for a separate change so this one does not overlap the parallel large-file save work (#1024).
- HEX saves. The server file gateway refuses binary saves today; the draft buffer handles bytes symmetrically, but no HEX behaviour is specified.
- Serialising two explicit Text-view saves issued back to back. This predates the change and is unchanged by it.
- Changing how external changes to the file are detected or resolved.

## Decisions

1. **Move the base, keep the draft.** A new `markSaved(payload)` on the draft buffer sets the base to the saved text or bytes and leaves the current draft alone. After a save the panel reads `isDirty()` instead of forcing `false`. Alternative: compare the saved text with the current text and call `replaceText` only when they match. Rejected: when they differ the base would stay at the pre-save content, so a later edit back to the saved text would wrongly read as dirty.
2. **Fold the newest editor text into the draft, without echoing it.** In the Text view the Monaco model can be ahead of `draftBufferRef` by one change event, so `saveCurrentFile` reads the editor's current text into the draft buffer before deciding dirty state. It does not call `setDraftText`: the editor's own change event does that, and writing the panel's text prop from here could put an older text back into an editor the user is still typing in. Alternative: trust `draftBufferRef` alone. Rejected: a keystroke in the last event-loop turn before the save completes would read as clean.
3. **The panel's own save does not reload content.** Each save path records the `FileInfo` it is about to publish in a ref, and the content load skips exactly that object for as long as it is current. The ref is not cleared on use, so a re-run of the effect for an unrelated dependency (or a development double-run) still skips it. Alternative: skip by path and mtime. Rejected: identity is exact and cannot match a later external refresh that happens to share an mtime. Alternative: clear the ref on first use. Rejected: a second run of the effect would then read the file over a dirty draft.
4. **Drop a stale load by draft revision.** The draft buffer counts changes to the draft (`getRevision()`; writing back the text it already holds is not a change). The content load notes the revision when its read starts and, if it moved while the read was in flight, drops the result and raises the existing external-change conflict: the draft now rests on content older than the file, and saving it silently would overwrite what the read found. Alternative: snapshot and compare the draft's content. Rejected: it costs two full encodes per load on files up to the in-memory limit, and misses an edit that was typed and undone during the read. Alternative: drop the read silently. Rejected: `fileInfo` would describe the new file while the draft's base is the old one, and the next save would overwrite the external change unseen. Alternative: never load over a dirty draft. Rejected: the explicit Reload-from-disk and engine switches rely on the load replacing the draft.
5. **Document saves track the text they sent.** The autosave session's `edit` records the text it sends, and writes it into the draft, before its first await, so text typed while a file session opens is not overwritten by it. `save` marks that text saved and derives dirty state from the draft, so the autosave controller's next pending revision (already serialised by `DocumentationAutosaveController`) is not reported clean early. Alternative: thread the text through the controller's `save(...)` call. Rejected: it widens the `DocumentationAutosaveSession` contract for no behavioural gain, since edit and save are already strictly paired by the controller.
6. **An explicit Document save flushes the autosave.** While the rich editor is mounted, `saveDocumentationDraft` returns the editor's autosave flush instead of writing the session itself, so there is only ever one pipeline writing it. Alternative: let both write and order their `markSaved` calls. Rejected: an autosave completing after an explicit save would move the base back to older text and leave a saved document marked dirty.
7. **Remember every own write.** `saveCurrentFile` and the autosave `save` add the written revision to the bounded history of the panel's own writes that the explicit Document save already keeps, and the watch handler checks that history first. Alternative: keep the single-use acknowledgement. Rejected: a repeated watch event for the same write, which was harmless while the panel was clean after every save, now reaches a dirty panel and would raise a false conflict.

## Risks / Trade-offs

- [Own writes are recognised by path, mtime and size, as the Document view already does] → An external write with the same size inside the same mtime tick as the panel's own write would be taken for the panel's; mtimes are sub-millisecond on the file systems Terminay supports, and the history holds only the last four writes.
- [The panel's `draftText` state could trail the editor after a save] → The editor already holds the newest text and reports it through its change event; `draftText` is not written on the save path.
- [Derived views (Preview, Tasks) used to refresh from the post-save read] → They render from `draftText`, which already holds the saved content.
- [The local dirty state differs from the server session's `dirty: false` after a save during typing] → Intentional: the server's session has the saved text; the newer text reaches it with the next edit or save, as for any other unsaved edit.

## Migration Plan

None. Rollback is reverting the commit.

## Open Questions

None.
