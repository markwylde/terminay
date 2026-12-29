# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Change: save-hex-edits

## In-Force ADR Context Reviewed

- ADR-0192, server-core file surface shared by both hosts. The gateway uses the existing file-session operations.
- ADR-0193, file-sized edits in command bodies. The existing raw-byte draft body carries HEX edits.
- ADR-0195, save checks the disk it replaces. The HEX save supplies the disk state the panel read.
- ADR-0199, strict UTF-8 text editing and BOM preservation. HEX uses bytes and Text retains its encoding behavior.
- ADR-0205, idle file sessions and project release. The HEX save uses the existing retry and cleanup flow.

## Repository-Level ADRs Created

None. The existing session, wire, and filesystem decisions cover this change.
