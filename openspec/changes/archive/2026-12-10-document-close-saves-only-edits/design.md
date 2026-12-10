## Context

ADR-0064 makes rich Markdown editing the Document view of a file panel over the panel's own server file session, autosaving through `DocumentationAutosaveController`. A file panel registers a save handler with the workspace (`useFilePanelSaveRegistration`). `requestClosePanel` in `App.tsx` runs it before closing a panel in the Document view (`autosaves: true`), and the save shortcut runs it for the active panel. In the Document view that handler was `saveDocumentationDraft`, which always sends the whole renderer draft buffer through `files.edit` then `files.save`. The server's `applyDraft` marks a session dirty on every edit, so the save always rewrites the file with an atomic replace.

The draft buffer starts as `''` and is filled by the content-load effect. For an editable panel a failed read was swallowed (only read-only grant tabs, ADR-0160, showed the error), so the buffer stayed `''`, the Document editor mounted empty, and the panel looked like an empty file. Closing then wrote `''` over the file.

The change stays inside the renderer. It crosses no privileged boundary: saves still go through the shared `FileViewerClient` and the server-owned file session with its revision preconditions, and grant tabs keep their read-only behaviour.

## Goals / Non-Goals

**Goals:**
- Closing or saving in the Document view writes only unsaved edits, and every pending edit reaches disk before the panel closes.
- Nothing is saved, and nothing can be typed, in the Document view before its content has loaded.
- A failed initial content read is visible and retryable instead of masquerading as an empty file.

**Non-Goals:**
- The "keep open or close" prompt after a failed close-time save that the spec describes; close keeps reporting the error and staying open, as today.
- Text and HEX explicit-save behaviour, and the Dockview `onSave` fallback, which only runs for a panel with no registered handler.
- Large-file Performant and HEX viewers, which read ranges on demand, and image and PDF previews, which read their bytes separately for display; their failure handling is unchanged.
- Typing-during-save revert in the editor (issue #1026), handled separately.

## Decisions

1. **Close and the save shortcut flush first, then save only what is still unsaved.** The Document view's registered handler (a) returns without writing while content has not loaded; (b) awaits `documentFlushRef` (the editor's autosave flush) and throws when it reports failure, so close stays open; (c) calls `saveDocumentationDraft` only if the panel is still dirty, which covers edits made in Text or HEX before switching to Document, which the controller never saw. Reload from disk after a conflict remounts the editor, so its controller drops the edits the user discarded. Alternative: flush only and remove `saveDocumentationDraft`. Rejected: it silently drops Text/HEX edits carried into the Document view, and `saveDocumentationDraft` owns the self-write watch reconciliation. Dirtiness is read from a ref kept in step with `isDirty`, because the handler runs between renders.
2. **`flush()` drains.** `DocumentationAutosaveController.flush()` awaits the in-flight save and then any edit queued behind it, until nothing is pending or a save fails. Before, it returned with the in-flight save, so an edit typed during that save was dropped when close disposed the controller.
3. **Content-loaded gate.** A `contentLoaded` state (with a ref for handlers) turns true once a whole-content read succeeds and stays true for the panel's life; later reloads replace already-loaded content, and the effect reruns after each save. The Document view shows the loading placeholder until it is true, a Text or HEX save writes nothing before it, and the autosave session's `edit` throws while it is false, so no path can send an unloaded buffer.
4. **Initial content-read failures are surfaced.** The content-load catch shows the shared `Unable to load file` banner with Retry when the panel is read-only (as before) or its content has never loaded. A reload failure after content loaded keeps the panel and its draft, as the recoverable-state requirements expect. This is the existing design-system `Banner`, so it adds no new UI pattern.

## Risks / Trade-offs

- [A transient initial read failure now replaces an editable view with an error] → It offers Retry; showing an empty editable document was the data-loss path.
- [The flush error on close is generic] → The editor's own notice carries the server's reason; the close error says the document could not be saved.

## Migration Plan

None. Rollback is reverting the commit.

## Open Questions

None.
