## 1. Reproduce

- [x] 1.1 Add `e2e/support/held-server-command.ts`, which holds one server command in Desktop's main process on its way from the window to the server, and `e2e/file-viewer-save-typing.spec.ts`: hold the `files.save` request, type while it is held, release it, and assert the typed text is kept and the panel stays dirty, for a Text-view save and a Document autosave. Verified: `npm run test:e2e -- e2e/file-viewer-save-typing.spec.ts` fails on unchanged code with the editor reverted to the saved text.

## 2. Fix

- [x] 2.1 Add `markSaved(payload)` and `getRevision()` to `src/services/fileViewer/draftBuffer.ts`, with unit tests in `scripts/file-viewer-draft.test.mjs` for text, bytes, a draft that moved on, one that did not, and the revision counter; add the file to `npm run smoke`. Verified: `npm run test:file-viewer-draft` passes.
- [x] 2.2 Record each save's published `FileInfo` in a ref the content load skips, and drop a content-load result when the draft revision moved while its read was in flight. Verified: by 2.3 and 2.4's end-to-end tests, and by the overtaken-read test in `e2e/file-viewer-save-typing.spec.ts`, which holds the read of a clean file changed on disk, types, and asserts the typing is kept and the conflict choice shown.
- [x] 2.3 In `saveCurrentFile`, fold the editor's newest text into the draft (without writing `draftText`), call `markSaved(payload)`, and set dirty state from `isDirty()`. Verified: the Text-view test in `e2e/file-viewer-save-typing.spec.ts` passes.
- [x] 2.4 In `saveDocumentationDraft` and the Document autosave session (`edit` records the text sent before any await, `save` marks it saved), derive dirty state from the draft rather than forcing clean. Verified: the Document autosave test in `e2e/file-viewer-save-typing.spec.ts` passes.
- [x] 2.5 Retain the revision of every own write (`saveCurrentFile`, autosave `save`) in the panel's bounded own-write history. Verified: both end-to-end tests assert no external-change notice after the save, and `e2e/documentation-sidebar-editor.spec.ts` self-write tests pass.
- [x] 2.6 Raise the external-change conflict when a content read is overtaken by an edit, and route an explicit Document save through the mounted editor's autosave flush; derive the Document view's dirty state from the draft; write only the draft (not the editor's text prop) before a Text-view save. Verified: `e2e/documentation-sidebar-editor.spec.ts` and the new end-to-end tests pass.

## 3. Check

- [x] 3.1 Build workspace dependencies (`npx turbo run build --filter=@terminay/client-core... --filter=@terminay/design-system... --filter=@terminay/protocol...`), then run `npx biome lint` on the changed files, `npx tsc --noEmit -p tsconfig.json` (no errors in the changed files), `npm run test:file-viewer-draft` and `npm run test:documentation`. Verified: all clean.
- [x] 3.2 Run `npm run test:e2e -- e2e/file-viewer-save-typing.spec.ts e2e/file-viewer-core.spec.ts e2e/documentation-sidebar-editor.spec.ts e2e/file-viewer-modes.spec.ts e2e/file-viewer-conflicts-large-files.spec.ts`. Verified: all pass.
- [x] 3.3 Run `openspec validate keep-text-typed-during-save` and `openspec validate --all`. Verified: this change is valid; `--all` reports only the 18 failures that main already has, all in other changes.
