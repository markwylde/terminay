## Context

`FileCatalog.list` returns 256 entries unless asked for more. It already accepts `offset` and `limit` options from the client. `FileViewerClient.listFolder` sends neither.

## Goals / Non-Goals

**Goals:** every item up to a limit in the Explorer and Folder tab; a true count; a note past the limit.

**Non-Goals:** virtualised lists, a "load more" control, server-side sorting options, and other listings (bot files, project root browser).

## Decisions

- **Paging lives in `FileViewerClient.listFolder`.** Every caller gets a whole listing, rather than each view looping. The result keeps the page shape: `truncated` and `nextOffset` mean the limit was reached.
- **The first page is the server's default; later pages ask for 1,000; limit 5,000.** A small folder costs one request, as it does now. A later page can exceed the 64 KiB frame header and travels in the body (ADR-0179). Alternative: 256 everywhere, rejected because the server re-reads and re-describes the directory for each page (ADR-0020 counts those lookups). The views are not virtualised, which bounds the limit.
- **The directory probe reads one page.** "Open shell in folder" only asks whether a path is a directory, so `listFolder` takes `singlePage`.
- **The List view sizes at most 256 subfolders.** It starts one folder-size job per subfolder, which one page used to bound; the rest show no size.
- **A failed page fails the listing.** The views keep what they showed.
- **`total` on the server page.** Without it a cut listing cannot state the true count. It is optional on the client: a server that predates it still pages, and the note and header then say "5,000+" rather than a total.
- **Header past the limit reads "N items".** The split into files and folders is unknown for items never fetched.
- **Entries are de-duplicated by path,** because a directory can change between two pages. The next change event refreshes the listing.

## Boundaries

`files.list` gains an optional `total` on its result. No authority, path-containment or process boundary changes: paging uses options the server already validates.

## Risks / Trade-offs

- [Sorting a cut listing sorts only what was read] → the note says "first", in listing order.
- [Each later page costs a full directory read] → only folders past 256 items pay it.

- [A directory changing between pages can skip an item] → the watch already re-lists it.
- [5,000 unvirtualised rows are slow to draw] → far above ordinary folders; lowering the limit is one constant.
