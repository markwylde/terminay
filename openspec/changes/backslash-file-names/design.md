## Context

POSIX directory reads return literal backslashes in names. The file-service
request format rejects those paths, and canonical resolution recognizes
backslashes as separators. Embedded and standalone hosts feed the same
catalog and task walker.

## Goals / Non-Goals

Keep the containing folder and the rest of the project usable. Full support
for addressing literal backslashes would require consistent path semantics
across file operations, protocol clients, and host path resolution.

## Decisions

Use one shared directory-entry check for listing, search, size, and task
aggregation. Keep validation for malformed names, then omit names containing
a backslash before they are joined into relative paths or passed to metadata
or filesystem operations. The server remains responsible for project and
folder authorization, including canonical and symlink checks for addressable
entries.

Recursive walkers still charge each enumerated entry against their existing
entry budget. Listing totals and pagination use the entries that can be
returned. Size sums the files the walk can address.

## Risks / Trade-offs

A file or subtree with a backslash in its name remains invisible to these
operations. Directly accepting those names would require defining a path
format that preserves the literal character through every layer that
currently interprets it as a separator.
