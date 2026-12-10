# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude
- Change: send-large-documents-in-frame-body

## In-Force ADR Context Reviewed

- openspec/adr/0179-a-json-query-result-too-large-for-the-header-travels-in-the-body.md - large query results use the body; this change applies the same idea to command requests.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - a newer Desktop may talk to an older server, so language text stays in the payload below a threshold.
- openspec/adr/0019-language-intelligence-from-server-hosted-language-server-extensions.md - language documents reach extension children over size-limited IPC, which this change does not alter.
- openspec/adr/0192-every-server-host-composes-the-file-surface-from-server-core.md - `files.edit` lives in server-core; a started standalone server test covers the changed operation.

## Repository-Level ADRs Created

- openspec/adr/0193-document-text-in-a-command-travels-in-the-body.md - file-sized text sent in a command travels in the frame body, metadata in the payload.

## Notes

ADR-0179 is not superseded: it covers query results; ADR-0193 covers command requests.
