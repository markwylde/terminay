# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (agent)
- Change: host-terminals-follow-server-recording-setting

## In-Force ADR Context Reviewed

- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md - recording is server-owned; the host starts recordings on its embedded server.
- openspec/adr/0011-security-trust-boundary-model.md - the host calls the server recording service directly inside the trust boundary; client authorization stays in the adapter.
- openspec/adr/0210-a-recording-cast-is-flushed-when-it-ends-not-per-event.md - unchanged; server recordings keep their finalization path.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

This aligns one host path with the existing server-owned recording decision; it does not introduce a new one.
