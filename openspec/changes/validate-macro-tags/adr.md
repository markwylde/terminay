# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Change: validate-macro-tags

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md governs authorization and handling untrusted data at the terminal boundary.
- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md places macro execution on the server owning the terminal.

## Repository-Level ADRs Created

None. The runner enforces an existing contract within the current server and PTY boundaries.
