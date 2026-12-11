## 1. Reproduce

- [x] 1.1 Add `e2e/documentation-close-save.spec.ts`: with whole-content reads of README.md faulted in the Electron main process (failing, or held as on a slow link), closing the Document view leaves the file unchanged; closing an untouched Document keeps its inode and mtime. Verified: `npm run test:e2e -- e2e/documentation-close-save.spec.ts` fails on unchanged code because the file is emptied and the untouched file is replaced.

## 2. Fix

- [x] 2.1 Make `DocumentationAutosaveController.flush()` drain edits queued behind an in-flight save. Verified: a new case in `DocumentationAutosaveController.test.ts` fails before and passes after.
- [x] 2.2 In `FilePanel.tsx`, track `contentLoaded` (also set when switching a large file to Monaco), show the loading placeholder in the Document view until it is true, refuse a Text or HEX save before it, and make the autosave session's `edit` refuse until then. Verified: `npx tsc --noEmit` and the close tests pass.
- [x] 2.3 Register a Document-view save that does nothing before content loads, flushes `documentFlushRef`, and calls `saveDocumentationDraft` only while still dirty. Verified: the close tests pass, and `documentation-sidebar-editor.spec.ts` (autosave and close coverage) still passes.
- [x] 2.4 Show the shared load-error banner with Retry when a panel's initial content read fails, keeping the panel on a later reload failure. Verified: an E2E test sees `Unable to load file` with Retry for a Document whose content read fails, and the document loads after Retry; screenshot captured.

## 3. Check

- [x] 3.1 Run `npm run lint`, `npx tsc --noEmit`, `npm run test:documentation`, the autosave controller test, `npm run check:ui` and `npm run test:ui-adherence`, and the Document and file-viewer E2E specs (`documentation-close-save`, `documentation-sidebar-editor`, `file-viewer-core`, `file-viewer-modes`) through `npm run test:e2e`. Verified: all exit 0.
- [x] 3.2 Run `openspec validate document-close-saves-only-edits` and `openspec validate --all`. Verified: this change is valid; `--all` reports failures only in the unrelated `add-terminay-bots` change.
