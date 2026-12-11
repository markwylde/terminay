# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (issue #1020)
- Change: project-typescript-needs-opt-in

## In-Force ADR Context Reviewed

- openspec/adr/0019-language-intelligence-from-server-hosted-language-server-extensions.md - decision 6 (project TypeScript first) is what this change reverses
- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md - the language server runs on the Terminay Server account, so project code runs there
- openspec/adr/0011-security-trust-boundary-model.md - project content is untrusted input to server code; this change applies that existing boundary and adds no new one
- openspec/adr/0020-per-operation-canonical-roots.md - containment of the opted-in path follows the same canonical-root rule
- openspec/adr/0083-windows-x64-desktop-joins-the-matrix-and-holders-prove-themselves-both-ways.md - path comparison uses native real paths so it holds on Windows

## Repository-Level ADRs Created

- openspec/adr/0198-a-projects-own-typescript-runs-only-after-an-opt-in.md - bundled TypeScript by default; project TypeScript only after an opt-in in the extension's configuration directory, contained in the project root; supersedes ADR-0019 decision 6; also records that the language server is never left to search the project and that type acquisition is off

## Notes

The ADR index in openspec/adr/README.md marks 0019 as superseded in part by 0198.
