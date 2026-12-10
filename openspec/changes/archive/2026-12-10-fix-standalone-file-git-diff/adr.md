# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: fix-standalone-file-git-diff

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - file and Git operations stay inside the project's canonical root; the shared adapter keeps that check.
- openspec/adr/0020-per-operation-canonical-roots.md - roots are canonicalized per operation; the adapter resolves the root on every request.
- openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md - folder-scoped diff and sparse save resolve the folder root per operation.
- openspec/adr/0108-every-server-host-composes-one-mcp-host-with-no-opt-outs.md - precedent for one shared composition with no host opt-outs.
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - grants stay refused for diff, mutation revision and sparse save.
- openspec/adr/0179-a-json-query-result-too-large-for-the-header-travels-in-the-body.md - the diff stays a body-carried JSON query result.

## Repository-Level ADRs Created

- openspec/adr/0192-every-server-host-composes-the-file-surface-from-server-core.md - file operations are server-core adapters that both server hosts register; hosts supply composition only.

## Notes

None.
