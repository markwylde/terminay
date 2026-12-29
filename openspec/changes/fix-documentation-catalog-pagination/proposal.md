## Why

Large projects can show the same document several times in Documentation and omit documents farther down the scan. Pagination resumes from a title-sorted result and spends the next page's entry budget on entries it has already walked.

## What Changes

- Resume bounded catalog scans in a stable path traversal order, including across pages with no Markdown documents.
- Include each project-relative document path once when the client combines pages.

## Capabilities

### Modified Capabilities

- `documentation-sidebar-and-editor` gains reliable continuation and unique document rows across bounded catalog pages.

## Impact

The change is scoped to the server catalog and workspace catalog controller.
