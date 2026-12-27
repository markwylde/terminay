## Why

A long macro script typed in Settings and not yet saved is lost when the connection blips: the editor shows the old script and the header says Saved (issue #1537). Workflow templates lose edits the same way. Each connection builds a new application client, the autosave store is memoised on that client, and so an empty store replaces the one holding the edits.

## What Changes

- The macro and workflow libraries are held per server. A new connection to the same server is put under the existing store, so waiting, refused and invalid edits stay, and saves it did not receive are sent again.
- Unsaved library edits are retained when the workspace is mounted again (a window on a remote Desktop server), and Settings reopens over them.
- Settings keeps the server it shows while that server is out of reach, and hands the libraries only that server's client.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `macros`: adds a requirement that unsaved macro edits survive a reconnect.
- `terminal-workflows`: adds the same for workflow templates.
- `settings-shortcuts-and-desktop-integration`: Settings stays on the server it shows while that server is out of reach.

## Impact

- `src/components/settings/libraryAutosave.ts`, `useLibraryAutosave.ts`, new `retainedLibraries.ts`.
- `useMacroEditor`, `macroLibrarySource`, `useWorkflowEditor`, `SettingsWindow`, `ConnectedWebRendererWorkspace`, `serverSelection`.
- New Chromium test `scripts/reconnect-keeps-library-edits.test.mjs` and harness, in `test:scripts:browser`.
- No protocol, server or privilege change, and no new UI.
