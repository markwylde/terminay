## Why

Import & Export rejects some macros that Terminay saves and exports. Valid titles over 200 characters and multiline Type steps can prevent the whole file from opening.

## What Changes

- Accept macro titles and step text within the server's default string limit.
- Apply the server’s default decoded UTF-8 byte limit to macro titles, descriptions, and individual step strings. Retain the 4 MiB bundle limit.
- Verify that exported macro titles and Type step text survive import exactly.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-import-export` gains explicit macro string bounds for bundle import.

## Impact

The Desktop bundle reader applies the bounds during portable item validation. The bundle format and version and the server write operations stay the same.
