# ADR Review Manifest

## ADR Review Completed

- Date: 2026-11-29
- Reviewer: Claude Code
- Change: agent-feed-recovery

## In-Force ADR Context Reviewed

- 0025 - detection stays in one library and one extension with no timer there
- 0028 (supersedes 0022) - a retry must be bounded by attempts or deadline; shaped the retry budget
- 0026 - prebuilt native modules, unchanged
- 0011 - host to extension child boundary: bounded, namespaced frames
- 0021, 0044 - idle and output-path cost
- 0041 - liveness deadlines; unchanged
- 0051 - agents are observed, not instrumented
- 0058, 0061, 0065, 0104 - live state, notification records, untracked presentation, acknowledgement

## Repository-Level ADRs Created

- openspec/adr/0154-the-host-recovers-session-sources-within-a-bounded-budget.md
- openspec/adr/0155-missing-agent-observation-is-unknown-not-working.md

## Notes

Titles and Status/Supersedes lines of every ADR were read, and the ADRs above were read in their Decision sections (0022, 0025 and 0028 whole). The rest concern unrelated areas and were not read in full. None is superseded by this change. Highest number in use before it: 0153.
