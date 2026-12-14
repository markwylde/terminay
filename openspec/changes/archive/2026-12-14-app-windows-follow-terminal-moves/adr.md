# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude
- Change: app-windows-follow-terminal-moves

## In-Force ADR Context Reviewed

- openspec/adr/0011 (security trust boundary model) - project and terminal-session boundaries are security boundaries; the mirror re-checks watchers against the moved terminal's boundary.
- openspec/adr/0037 (app windows reach a terminal through Terminay's gateway) - a window belongs to its terminal session; unchanged, and the window's project now follows that session.
- openspec/adr/0039 (views mirrored from the controlling client) - the server still relays and keeps nothing.
- openspec/adr/0043 (a terminal changes project by retiring its identity) - app windows join the owners that follow the workspace commit; work bound to the retired identity ends.
- openspec/adr/0046 (window attachments are a streamed scratch write) - an upload under way at a move is abandoned and leaves no partial file.
- openspec/adr/0074 (MCP capability follows a moved terminal and never widens) - unchanged; the window does not widen any capability.
- openspec/adr/0076 (windows outlive a server restart) - the stored record carries the project the terminal moved to.

## Repository-Level ADRs Created

None. The change applies ADR-0043 to one more owner.

## Notes

None.
