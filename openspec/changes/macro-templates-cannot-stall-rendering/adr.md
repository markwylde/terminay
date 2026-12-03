# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude
- Change: macro-templates-cannot-stall-rendering

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - caller-supplied template text is untrusted data inside the server; the fix keeps it from stalling the server
- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md - macros render on the server that owns the terminal, so a stall there blocks every project on it
- openspec/adr/0057-nothing-written-into-a-terminal-is-a-secret.md - unaffected; rendering output is unchanged

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A tactical regex correction inside the existing data-only template subset, applied to its server and renderer copies.
