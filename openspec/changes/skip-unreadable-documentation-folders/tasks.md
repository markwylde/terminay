## 1. Server catalog

- [x] 1.1 Keep scanning after a descendant directory listing fails and report an unreadable-directory partial result without a continuation cursor when discovery finishes. Verify `EACCES` before a readable README and MDX guide, including nested skipped folders and a partial result with no readable documents.
- [x] 1.2 Preserve root failures, cancellation, and scan limits. Verify with tests covering a failed root listing, abort during directory enumeration, a non-listing error, and a page limit after a skipped folder with the existing reason and cursor.

## 2. Verification

- [x] 2.1 Run the catalog tests, server-core typecheck, spec coverage, and `openspec validate --all`. Use the Docker browser-workspace fixture to verify that the pane lists the README and marks the tree partial, and capture the pane for the pull request.
