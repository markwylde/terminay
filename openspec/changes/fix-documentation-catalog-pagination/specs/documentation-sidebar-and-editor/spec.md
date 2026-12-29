## MODIFIED Requirements

### Requirement: Document catalog query

The server SHALL own document discovery and expose it as one bounded catalog query taking a project identity, an optional known catalog revision, and bounded paging options. Its metadata SHALL report the catalog revision, scanned entry and file counts, a partial reason when limits stopped the scan, a next cursor when more records remain, and the root observation capability. Its body SHALL carry a bounded structured list of folder and document records, where a document record contains its project-relative path, its `md` or `mdx` extension, its display title, whether that title came from frontmatter or the filename, and a bounded diagnostic when title parsing failed. The client SHALL NOT discover documents by repeatedly expanding file-explorer directories.

When a page reaches a resumable scan or result limit, the catalog SHALL provide a continuation cursor if the scan can make forward progress. Reusing the cursor SHALL continue from the page's traversal boundary without charging previously processed entries against the new page's entry budget. Across pages of a static project, the client SHALL list each discovered document path once and preserve the document tree's display ordering. Subtrees outside the allowed depth SHALL be skipped and their omission SHALL keep the merged result partial.

#### Scenario: Requesting a project catalog
- **WHEN** a client requests the document catalog for a project
- **THEN** it receives the catalog revision, scanned entry and file counts, any partial reason, any next cursor, the root observation capability, and a bounded list of folder and document records

#### Scenario: Document record contents
- **WHEN** a document record is returned
- **THEN** it carries the project-relative path, the `md` or `mdx` extension, the display title, the title source, and any bounded title diagnostic

#### Scenario: Catalog limits reached
- **WHEN** traversal depth, entry count, file count, inspected bytes, result bytes, or duration reaches its bound
- **THEN** the result is marked partial with its reason and any next cursor

#### Scenario: Cross-project request
- **WHEN** a catalog query names a project the authenticated client is not authorized for
- **THEN** the request is rejected and no records are returned

#### Scenario: Titles sort differently from paths

- **WHEN** the catalog reaches its file or result limit and a page's display titles sort differently from traversal order
- **THEN** the next page continues from the traversal boundary and paging returns every matching document path once

#### Scenario: No documents before an entry boundary

- **WHEN** an entry-limited page scans only non-document entries
- **THEN** the page includes a cursor and subsequent pages can reach documents beyond that boundary

#### Scenario: Pages contain overlapping paths

- **WHEN** the client combines catalog pages that repeat a document path
- **THEN** the tree lists that path once and keeps distinct paths even if their display titles match

#### Scenario: A document cannot fit into a page

- **WHEN** a document and its ancestor folder records exceed an empty page's result bounds
- **THEN** discovery stops with a terminal partial result if that document is next on an empty page

#### Scenario: A subtree exceeds the scan depth during pagination

- **WHEN** a subtree exceeds the depth bound and the scan later reaches a resumable page boundary
- **THEN** discovery can continue to documents in later eligible subtrees and the merged catalog remains partial

#### Scenario: The client cannot continue

- **WHEN** the client reaches its request bound or receives a repeated cursor while paging a partial catalog
- **THEN** it stops requesting pages and the merged catalog remains partial
