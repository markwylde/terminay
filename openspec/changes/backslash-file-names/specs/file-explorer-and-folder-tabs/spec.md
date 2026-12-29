## MODIFIED Requirements

### Requirement: Bounded directory catalog, search, and size traversal

The server catalog SHALL expose project-relative bounded directory pages,
filename search, non-following folder-size traversal, and create, rename, and
delete commands. Ordinary files and directories MAY reuse the contained listing
metadata the server already holds so a tree does not re-stat every child, and an
entry whose directory read already reports whether it is a symbolic link SHALL
be described from that report rather than probed again. Symlink children SHALL
still be canonicalized; an accessible symlink SHALL
report the kind it resolves to, so a link to a directory is presented as a
folder, and escaped symlinks SHALL be reported as inaccessible metadata and MUST
NOT be traversed. A symlink MUST NOT be renamed or written through. Deleting a
symlink SHALL remove the link itself and MUST NOT follow or remove its target;
the link SHALL be addressed through its canonicalized parent so a path whose
parent chain leaves the project is still rejected. Search and size traversal
SHALL enforce entry, depth, and byte caps, honour ignored-directory patterns,
and accept cancellation. Listing, search, and size traversal SHALL skip
entries whose names contain a literal backslash and continue processing
addressable entries within their bounds. Listing totals and pagination
SHALL exclude those entries. Recursive traversal SHALL skip an omitted
directory's contents and count the omitted entry toward its traversal budget.

#### Scenario: Escaped symlink

- **WHEN** a directory contains a symlink resolving outside the project scope
- **THEN** it is reported as inaccessible metadata and is not traversed

#### Scenario: Symlink to a directory

- **WHEN** a directory contains an accessible symlink to a directory
- **THEN** the entry reports the directory it resolves to and is presented as a
  folder

#### Scenario: Deleting a symlink

- **WHEN** a symlink inside the project is deleted, including one pointing
  outside it
- **THEN** the link is removed and its target is left intact

#### Scenario: Deleting through an escaping parent

- **WHEN** a delete names a path whose parent chain resolves outside the project
- **THEN** the server rejects it before touching the filesystem

#### Scenario: Cancelled search

- **WHEN** a filename search or folder-size traversal is cancelled
- **THEN** the traversal stops and returns without exceeding its entry, depth,
  or byte caps

#### Scenario: Link-ness already known from the directory read

- **WHEN** a directory read reports that an entry is not a symbolic link
- **THEN** the entry is described without an additional link probe
- **AND** the entry is still reported with its canonical kind and metadata

#### Scenario: Link-ness not reported by the directory read

- **WHEN** a directory read does not report whether an entry is a symbolic link
- **THEN** the catalog determines link-ness itself before describing the entry

#### Scenario: Folder entry with a literal backslash

- **WHEN** a POSIX folder contains files and a directory with literal backslashes in their names alongside addressable files
- **THEN** listing the folder counts and paginates only the addressable entries
- **AND** project search still returns matching addressable paths elsewhere in the project and skips descendants of the omitted directory
- **AND** the catalog size walk counts only addressable file bytes

### Requirement: Bounded recursive Markdown task aggregation

Recursive Markdown task aggregation SHALL be server-owned. It SHALL canonicalize
each project-relative child before reading, skip configured ignored directories
and symlinks, skip entries whose names contain a literal backslash and their descendants, parse
checkbox tasks outside fenced code, and return heading and file metadata with deterministic progress statistics. Traversal, decoded bytes,
files, labels, and task output SHALL be bounded; ranged reads SHALL be
sequential and cancellable. The application protocol SHALL carry the complete
bounded aggregate outside the small JSON envelope, so normal folder task views
are not capped to a preview-sized partial result. Only an explicit traversal,
byte, file, label, task, or cancellation bound MAY mark the result partial.

#### Scenario: Checkboxes inside fenced code are ignored

- **WHEN** a Markdown file contains a checkbox line inside a fenced code block
- **THEN** it is not parsed as a task

#### Scenario: Normal folder aggregate is complete

- **WHEN** a folder task view is aggregated within all bounds
- **THEN** the complete aggregate is delivered outside the small JSON envelope
  and is not marked partial

#### Scenario: Bound reached

- **WHEN** a traversal, byte, file, label, task, or cancellation bound is reached
- **THEN** the result is marked partial and remains responsive

#### Scenario: Task scan encounters a name with a literal backslash

- **WHEN** a POSIX folder contains a Markdown file and a subfolder with literal backslashes in their names alongside addressable Markdown files
- **THEN** aggregation counts each omitted entry toward its traversal budget and returns the tasks from the addressable Markdown files without entering the omitted subfolder
