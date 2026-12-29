## 1. Reproduction

- [x] 1.1 Retain the four baseline regressions and record failing and passing output in the pull request.

## 2. Catalog and client

- [x] 2.1 Implement and verify pre-order continuation with reordered listings, directory boundaries, path prefixes, removed entries, and multiple empty pages. Validate malformed cursors at the adapter and check that crafted cursor paths respect discovery filters.
- [x] 2.2 Verify exact entry and file bounds, atomic result admission with folder records, a terminal oversized document, cancellation, a zero-progress timeout, and continuation past an over-depth subtree.
- [x] 2.3 Verify client deduplication including changed metadata and distinct paths with equal titles, continuation through empty pages, and partial results after depth omissions, a repeated cursor, and the eight-request bound with and without an outstanding cursor.

## 3. Verification

- [x] 3.1 Verify the unique document count and visibility of documents past the entry limit in Docker E2E. Capture screenshots for the pull request.
- [x] 3.2 Run OpenSpec validation, lint, type checking, and Documentation tests.
