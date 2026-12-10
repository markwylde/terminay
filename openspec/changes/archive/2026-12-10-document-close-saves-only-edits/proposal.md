## Why

Closing a Markdown file's tab in the Document view can empty the file (issue #1027). If the tab is closed before its content has arrived, over a slow link, or after the read failed, the close writes an empty document over the file on disk. Even a document that loaded and was never touched is rewritten every time its tab closes, although the product already promises that closing without typing saves nothing.

The close path saves the panel's whole draft buffer unconditionally: `requestClosePanel` calls the Document view's registered save, which sends `editSession(..., draftBuffer.getText())` and then `saveSession`. The buffer starts as `''` and is filled only when the content read completes, and a failed read of an editable file is swallowed, so the panel looks like an empty file.

## What Changes

- Closing a file panel in the Document view, or using the save shortcut there, flushes the editor's pending autosave, waiting until every pending edit (including one typed while an earlier save was in flight) is on disk. It writes the whole draft only when the panel still has unsaved edits after that, such as edits carried over from Text or HEX. With nothing unsaved, nothing is written.
- The Document view saves nothing, by autosave, close, or the save shortcut, until the panel's content has loaded, and it shows no editable surface before then.
- When a panel's initial content read fails, the panel shows the file viewer's accessible load error with **Retry**, editable or not, instead of an empty view that looks like an empty file. A later reload failure after content has loaded keeps the panel and its draft as they are.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `documentation-sidebar-and-editor`: adds "Document view saves only loaded content": nothing is saved or editable before the content loads, close and the save shortcut save only unsaved edits and drain every pending edit, with scenarios for closing before the content loads, after a failed read, with an edit made during an in-flight save, after switching in from Text with unsaved edits, and the save shortcut before load.
- `file-viewer`: "Initial load failure surface" covers a failed initial content read as well as a failed metadata request, for editable panels too.

## Impact

- `src/components/file-viewer/FilePanel.tsx`: the Document view's registered save, content-loaded tracking, the autosave session's `edit`, the Document surface's render gate, and the initial content-load failure handling.
- `src/components/file-viewer/DocumentationAutosaveController.ts` and its test: `flush()` drains edits made while a save is in flight.
- `e2e/documentation-close-save.spec.ts`: new Docker E2E coverage, with a main-process fault on whole-content reads.
- No protocol, preload, server or design-system change. No new dependency.
