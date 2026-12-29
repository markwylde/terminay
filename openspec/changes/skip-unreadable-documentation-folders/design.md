## Context

The server's Documentation catalog resolves each directory through the canonical project path resolver before listing it via the project's storage adapter. A failed listing currently rejects the catalog query.

## Decisions

- Handle failures from the storage directory listing for a project-relative descendant. Both production adapters use the host filesystem, so a failed listing of an authorized descendant is treated as an unreadable subtree. Propagate typed file-service errors and failures at the project root. Pass abort errors and an aborted request signal through the existing cancellation handling, which returns a cancelled partial result for an AbortError.
- Track skipped folders within each scan independently of the conditions that stop traversal. A limit or cancellation retains its existing partial reason and cursor behavior. A scan that only skipped unreadable folders reports `unreadable_directory` without a cursor. This adds no state to the cursor.
- Keep canonical resolution and authorization ahead of the read, with the existing handling for resolver and document metadata failures. The adapter sends the reason through the existing text metadata. The client uses the partial flag to render its generic partial-catalog status with the discovered documents.
