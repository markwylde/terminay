## ADDED Requirements

### Requirement: Large live Codex journals

The bundled detector SHALL recover a live Codex turn on startup even when the journal exceeds the runtime's string limit. It SHALL read the journal in bounded chunks, discard processed transcript records and continue following appends.

#### Scenario: Restart mid-turn

- **WHEN** the server starts after a task start near the end of a large open journal
- **THEN** the source publishes running and publishes idle when the task completes
