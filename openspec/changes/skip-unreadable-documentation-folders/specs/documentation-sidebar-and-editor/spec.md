## MODIFIED Requirements

### Requirement: Bounded discovery

Discovery SHALL be bounded by entry count, depth, bytes inspected, elapsed time, and cancellation. A partial result SHALL be explicit and SHALL remain navigable.

If a descendant folder is unreadable during enumeration, discovery SHALL skip its subtree and return the documents discovered within the scan bounds in a partial catalog. If skipped folders are the only cause, it SHALL report `unreadable_directory` without a next cursor.

#### Scenario: Bound reached
- **WHEN** discovery exceeds its entry, depth, byte, or time bound, or is cancelled
- **THEN** the partial result is explicitly marked and remains navigable

#### Scenario: Unreadable folder alongside readable documents
- **WHEN** the server fails to list a descendant folder before discovering readable Markdown or MDX documents elsewhere in the project
- **THEN** it returns the readable documents in a partial catalog marked `unreadable_directory`, with no next cursor if discovery reaches the end

#### Scenario: Project root listing fails
- **WHEN** the server fails to list the project root
- **THEN** the catalog request reports the failure

#### Scenario: Discovery stops after skipping an unreadable folder
- **WHEN** a scan limit is reached or discovery is cancelled after skipping an unreadable folder
- **THEN** the catalog reports the limit or cancellation and any associated continuation cursor
