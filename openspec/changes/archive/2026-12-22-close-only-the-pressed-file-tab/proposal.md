## Why

Closing a file tab also closes file tabs in other projects and folders, and their unsaved edits are lost with no message (#1449). Every folder workspace numbers its file tabs from 1, and the close request is window-wide and names only the tab id, so every mounted workspace holding that id closes its own tab.

## What Changes

- Closing a file, folder, pull request or issue tab, from its close button or the phone switcher, closes that one tab.
- The ids of those panels are unique across the window, so anything that names a panel by id alone names one panel.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-and-project-tabs`: closing a file, folder, pull request or issue panel leaves every other workspace's panels open.

## Impact

Renderer only (`src/App.tsx` and a small id module under `src/workspace/`), with its tests (`e2e/file-tab-close-scope.spec.ts`, the unit test listed in `package.json`, `openspec/coverage-gaps.json`). No server, protocol or visible UI change.
