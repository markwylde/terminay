# ADR-0189: A damaged holder runtime in use is replaced beside it

Status: accepted, supersedes ADR-0095 in part
Date: 2026-12-08
Supersedes: ADR-0095-session-holders-retain-bounded-terminal-presentation-in-memory (only the runtime-copy rule it keeps from ADR-0086 §2, "every holder of one build runs from that build's single copy")

## Context

On Windows, holders run from a copy of the runtime made per build (ADR-0086 §2, kept by ADR-0095), and the copy is verified before each use and set aside and rebuilt when damaged (ADR-0088). Its files can be damaged or removed while a holder still runs from it. Windows then refuses to rename or delete the directory, so it cannot be set aside, and with one copy per build no new holder can start until every old holder exits (issue #772).

## Decision

1. A copy that anything runs from is never moved, overwritten or deleted.
2. When a damaged copy cannot be set aside because it is in use, the runtime is copied again under a unique name beside it (`<key>.alt-<random>`), and new holders of the build start from that copy. While the damaged copy stays in use, a verified copy beside it is reused rather than another made.
3. The usual name stays preferred: once the damaged copy is free, it is set aside and the runtime is copied again under its usual name.
4. Pruning keeps the copy a preparation chose and every copy in use, and removes the rest. A copy pruning cannot remove never fails a holder start.

Everything else in ADR-0095 and ADR-0088 stays in force: a copy is used only once complete and verified, and removed once nothing runs from it, never while something does.

## Consequences

- Holders of one build can run from more than one copy for a while. Pruning already tells copies in use by Windows' refusal to delete a running image, so nothing tracks which holder uses which copy.
- Each extra copy costs about 200 MB until it is unused.
- Diagnostics report a fallback copy as `recopied-corrupt` and its reuse as `reused`; replacing the damaged copy once free reports a second `recopied-corrupt`.

Rejected alternatives: retrying the rename (a holder can live for days); repairing the damaged copy in place (Windows refuses to overwrite a running image, and it would disturb that holder); failing with a clearer error (terminals still cannot start).
