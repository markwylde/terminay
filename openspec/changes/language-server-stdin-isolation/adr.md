# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Change: language-server-stdin-isolation

## In-Force ADR Context Reviewed

- ADR-0019, decisions 2 and 4, assigns language server lifecycle and stdio to the extension host and scopes each session to its project and language.
- ADR-0198 supersedes the TypeScript launch selection in ADR-0019 decision 6.

## Repository-Level ADRs Created

None. Handling a child stream error implements the existing language server ownership decision.
