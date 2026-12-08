# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-08
- Reviewer: Claude (Opus 5.5)
- Change: paste-path-shell-quoting

## In-Force ADR Context Reviewed

- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md - a terminal runs on its server, so its shell is chosen there.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - a window's server may run a different OS from the client, so quoting cannot come from the client.
- openspec/adr/0082-shell-integration-is-a-server-managed-launch-layer-fed-only-by-data.md - shell classification already lives in the server's launch layer.
- openspec/adr/0113-dropped-files-are-a-streamed-scratch-write-on-the-terminals-own-server.md - which path is inserted for a drop; unchanged, only its quoting changes.
- openspec/adr/0116-a-session-holder-takes-new-sessions-only-while-its-environment-is-healthy.md - its degraded flag is the precedent for a session fact returned on attach.
- openspec/adr/0162-a-server-ui-reads-the-clipboard-only-for-a-paste-the-host-saw.md - the clipboard read gate; the new argument does not widen it.

## Repository-Level ADRs Created

- openspec/adr/0189-an-inserted-path-is-quoted-for-the-shell-its-server-launched.md - the server classifies each terminal's path quoting and reports it on attach; one shared quoting in `@terminay/protocol`; unknown means POSIX.

## Notes

No in-force ADR is superseded. `openspec/adr/README.md` indexes ADR-0189.
