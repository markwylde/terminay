## Why

A POSIX filename containing a literal backslash prevents its folder from opening and can break project-wide filename search. The same error stops folder-size calculation and Markdown task aggregation. The file service currently cannot address these names through its project-relative paths.

## What Changes

- Omit files and directories with backslashes in their names from catalog listings and recursive scans. Continue processing addressable siblings.
- Keep skipped names out of listing totals and search results, and skip the contents of any omitted directory.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-explorer-and-folder-tabs` gains rules for listing, search, folder size, and Markdown task aggregation when the disk contains names with backslashes.

## Impact

The shared server-side file service serves both embedded desktop and standalone hosts. The change uses the existing request and response formats. The separate
observation folder-size job uses native POSIX paths and can count entries
that the project-relative catalog omits.
