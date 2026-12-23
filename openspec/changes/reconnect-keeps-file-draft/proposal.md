## Why

Typing in a file tab without saving, then losing the connection for a moment, loses the text: the tab comes back showing the file on disk, still marked unsaved, with no question and no warning (issue #1456). This happens because each connection builds a new file client, which makes the panel read the file again over the draft. A change of a linked folder's connection context does the same, and a workspace remount drops the tab and its draft.

## What Changes

- A file panel holding unsaved edits keeps them when its file client is replaced. If the file on disk no longer matches what the edits rest on, the panel offers the existing Reload from disk / Keep local edits choice.
- Unsaved edits are retained outside the panel. A workspace that is mounted again reopens the tabs that held them.
- Saving, reloading and closing with Discard drop the retained edits.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: adds a requirement that unsaved edits survive a reconnect.

## Impact

- `src/components/file-viewer/FilePanel.tsx`: tracks the disk state the draft rests on, never reads over a dirty draft, declares that state as the save base, retains and restores drafts.
- `src/services/fileViewer/retainedDrafts.ts` (new): the in-memory store of unsaved drafts.
- `src/components/file-viewer/FilePanelSaveRegistry.tsx`, `src/App.tsx`: a close drops the retained draft; a mounted folder workspace reopens its retained tabs.
- New Chromium test `scripts/reconnect-keeps-file-draft.test.mjs` and harness, in `test:scripts:browser`.
- No protocol, server or privilege change, and no new UI.
