## Why

A folder with more than 256 items is cut short in the Explorer and the Folder tab, and nothing says so (#1457). The server pages listings and marks a page truncated with a `nextOffset`; the client reads one page and both views ignore the mark. The Folder tab header counts only what arrived.

## What Changes

- A directory listing reads every page the server offers, up to 5,000 items.
- A page reports how many items the directory holds.
- A listing cut short at the limit says so in the Explorer and the Folder tab, and the Folder tab header gives the directory's true item count.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-explorer-and-folder-tabs`: a directory listing shows every item or says it is cut short.

## Impact

`packages/client-core` (`listFolder`), `packages/server-core` (`FileCatalogPage.total`), the Explorer tree and the Folder tab.
