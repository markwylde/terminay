# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (agent)
- Change: cli-provider-requests-always-settle

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - provider CLIs stay inside the server's process boundary; unchanged.
- openspec/adr/0014-declared-provider-capabilities-proven-against-real-clis.md - provider capabilities and CLI invocation; this change does not alter which commands run or how.
- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md - provider execution stays on the server machine.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Settling on the child's exit with a bounded drain grace is a local correctness fix inside `runCli`, captured by the added requirement in `ai-tab-metadata`.
