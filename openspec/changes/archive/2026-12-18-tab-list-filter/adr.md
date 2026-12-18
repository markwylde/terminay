# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-18
- Reviewer: Claude Opus 5.5 (workflow agent)
- Change: tab-list-filter

## In-Force ADR Context Reviewed

Depth of review: ADR titles up to 0218 were screened by scope, and the ones below were read.

- openspec/adr/0191-searching-lives-in-the-command-bar-and-content-is-searched-by-its-server.md - finding content belongs to the Command Bar, while filtering a list already on screen stays with that list; this change filters the Tabs list the client already holds.
- openspec/adr/0058-a-fact-taken-from-terminal-output-is-live-server-state-and-never-a-workspace-commit.md - terminal titles are live server state; the filter reads them from the title store while a query is active and never writes them into workspace rows.
- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - presentation state may stay on the client; the filter is not even stored.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. It adds a client-side filter to one list and scopes an existing shortcut by focus.

## Notes

The highest ADR sequence number in use is 0218.
