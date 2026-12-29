# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Reviewer: Recorded in the Terminay workflow's proposal review step
- Change: preserve-posix-shell-symlinks

## In-Force ADR Context Reviewed

- `openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md`
  establishes the server as the owner of shell discovery and terminal execution.
- `openspec/adr/0082-shell-integration-is-a-server-managed-launch-layer-fed-only-by-data.md`
  limits shell integration to supported invocations.
- `openspec/adr/0190-an-inserted-path-is-quoted-for-the-shell-its-server-launched.md`
  bases path quoting on the launched shell.

## Repository-Level ADRs Created

None. Preserving the executable spelling corrects shell resolution within the
existing server boundary.
