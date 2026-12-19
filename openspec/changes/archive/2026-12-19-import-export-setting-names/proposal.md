## Why

In Settings › Import & export, the rows under **Settings** read `ai`,
`appearance`, `files`, `interaction` and `scrolling`. The Settings sidebar calls
the same categories AI, Appearance, Files, Interaction and Scrolling, and
`keyboard` would read nothing like its sidebar name, Shortcuts. Each server's
cell reads `● present`, which does not say what is present or where (issue
#1333).

The rows print the category id that identifies the item between servers, and
the cell prints the name of an internal state.

## What Changes

- A settings category is shown by the name the Settings sidebar gives it,
  everywhere Import & export names it: matrix, review and results.
- The text filter, and the order in all three places, use the name that is shown.
- A cell that holds an item with no single source copy to compare it with reads
  **On** and the server's name, such as **On Local**, or **In** and the file's
  name for an imported file.
- The category id still identifies the item between servers and in bundle files,
  so existing bundle files import as before.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-import-export`: settings categories are shown by their sidebar names,
  and a cell with nothing to compare names the server or file that holds the
  item.

## Impact

- `src/importExport/` (item naming, matrix and plan order) and
  `src/components/settings/ImportExportCategory.tsx` and its CSS.
- Tests: `src/importExport/importExport.test.ts`, `e2e/import-export.spec.ts`.
- No change to the protocol, the bundle format, server state or the host.
