## Context

The catalog currently takes a continuation from the title-sorted documents. The next request starts counting directory entries from the root. The controller combines pages and already deduplicates folders by relative path.

## Goals

- Resume a bounded scan at a stable project-relative path, including from a page with no documents.
- Keep page byte and record limits and render unique document paths in display order.

## Decisions

- Walk directories depth first with sibling names in deterministic code-unit order. Record the last handled entry in pre-order. A directory becomes the boundary once its entry is charged, before scanning its children. Finishing its children never moves the boundary back to the directory. A file deferred by a page limit stays beyond the boundary.
- Seek by cursor components so earlier sibling subtrees are skipped. Revisit only the cursor's ancestor chain and, if it still exists as an eligible directory, the directory at the cursor. This leaves its unvisited children reachable. A removed or replaced cursor entry still defines an ordering boundary. Every descent uses the normal valid-name, directory, symlink, ignore, depth, and canonical resolver checks.
- The query adapter rejects a malformed cursor. Cursors are project-relative paths within the adapter's length limit, with slash separators and no empty, dot, dot-dot, or backslash components. The cursor is an ordering hint. The authorized server project and canonical resolver govern every read.
- Check the entry and file limits before admitting the next eligible entry or Markdown file. Exactly filling either limit yields a complete page if traversal ends there. Admit a document and its new ancestor folder records together only when both the record cap and the UTF-8 JSON body byte cap permit them. Cursor metadata travels outside the JSON body. A document that overflows after other documents waits for the next page. If it would overflow an empty page, return a terminal partial result. Metadata inspection reads a bounded prefix per document. Sort emitted records by display title.
- Skip over-depth subtrees and record the depth omission. A page can report that omission and still carry a cursor from an entry, file, duration, or result boundary. Cancellation ends the request without a cursor. A timed-out page continues only if it handled a new entry. The client retains depth omissions from any page in the merged partial state. A resumed page may also flag an unreadable directory skipped before its boundary so the client retains that omission while the page still reports its scan limit.
- Keep the first record for each path when merging documents or folders. The tree sorts the combined records by display title. Follow advancing cursors even through empty pages. Stop after eight requests or when any cursor repeats and retain the partial result.

## Risks / Trade-offs

- Each page still enumerates and sorts the directory listings on its active traversal path because the storage adapter returns whole directory listings. Earlier sibling subtrees can be skipped entirely.
- Files added before the cursor during a paged query are picked up by a later refresh. The query observes the live project.
