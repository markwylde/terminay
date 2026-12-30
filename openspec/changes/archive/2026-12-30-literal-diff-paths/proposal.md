## Why

Opening `[id].ts` in Diff can show edits to `i.ts` and `d.ts` under the wrong filename. Route files with bracketed names need the same accurate comparison with HEAD as any other file.

## What Changes

- Select the requested file literally when computing a single-file diff.
- Report no changes for an unchanged bracketed file and show only its own hunks when it is edited.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer` requires the server-generated diff to contain only changes to the requested file.

## Impact

The server-side Git diff invocation changes for file-specific requests. The existing file viewer response supplies the corrected hunks and no-change state.
