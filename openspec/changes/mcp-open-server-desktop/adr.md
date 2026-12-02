# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-02
- Reviewer: Claude
- Change: mcp-open-server-desktop

## In-Force ADR Context Reviewed

- openspec/adr/0070-an-agents-view-operations-are-applied-by-the-client-it-is-talking-from.md - `openDesktop` is one more view op, applied by the agent's client, with the reply treated as untrusted.
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - with ADR-0098 and ADR-0100, which supersede parts of it: workspace reach may name any project, and project reach only its own, as for `open_file`.
- openspec/adr/0103-mcp-never-moves-the-users-view-implicitly.md - opening and showing the tab is `open_desktop`'s stated purpose, and `focus: false` leaves the view in front.
- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - Home desktop tabs stay out of scope.
- openspec/adr/0049-a-folder-groups-panels-and-is-not-an-identity-boundary.md - a desktop tab placed in a folder carries no authority.
- openspec/adr/0145-the-server-desktop-is-one-whole-screen-display-terminay-owns-reachable-only-through-a-private-socket.md - unchanged; nothing new reaches the display.
- openspec/adr/0146-the-server-desktop-is-a-server-wide-trust-domain-with-one-controlling-client.md - superseded in part by ADR-0161: decision 2's clause that MCP principals learn nothing of the state. MCP principals still get no desktop operation.
- openspec/adr/0147-bot-and-server-desktops-share-one-remote-desktop-package-and-differ-only-in-connector-and-authority.md - unchanged.

## Repository-Level ADRs Created

- openspec/adr/0161-an-agent-opens-a-server-desktop-tab-through-its-client-and-learns-only-its-state.md - accepted, supersedes ADR-0146 in part. An agent opens a desktop tab as a workspace view op, gets no desktop operation, and learns only the desktop's coarse state, read by the server from its own desktop service.

## Notes

Only ADR-0146 decision 2's no-state clause is superseded; its refusal of desktop operations to MCP principals, and every other decision, stay in force.
