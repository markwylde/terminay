## Why

Exporting an automation can bundle a different macro when two source macro names match after trimming and ignoring case. Importing that bundle can bind the automation to a different command. A shared custom shell profile name can cause the same error.

## What Changes

- Refuse the export when a selected item references a macro or custom shell profile whose name matches multiple items of that kind on the source.
- Use the existing export notice to identify the referring item and the duplicate dependency before opening the save dialog.

## Capabilities

### Modified Capabilities

- `server-import-export` gains a duplicate-dependency check for bundle export.

## Impact

The client-side bundle builder checks source dependency names before saving. Bundle references continue to use names, and the file schema and server operations stay the same.
