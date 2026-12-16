# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (agent), with an Antigravity proposal review
- Change: open-file-shows-any-path

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - client-supplied paths never define authority; the server decides scope.
- openspec/adr/0020-per-operation-canonical-roots.md - the root is canonicalised per operation; the open check canonicalises it once for its one decision.
- openspec/adr/0045-the-mcp-adapter-may-read-a-document-the-agent-names.md - decision 4 ("the only file read in the MCP surface") is superseded in part by ADR-0212.
- openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md - file operations stay checked against server-resolved roots; crossed only through the grant.
- openspec/adr/0070-an-agents-view-operations-are-applied-by-the-client-it-is-talking-from.md - `open_file` is relayed to the agent's client, which decides only where the tab goes.
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - project reach vs workspace reach decides which project the file opens in.
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - the grant reused; its issuer rule is superseded in part by ADR-0212.

## Repository-Level ADRs Created

- openspec/adr/0212-open-file-shows-a-file-outside-the-project-through-a-single-file-grant.md - `open_file` checks the file on the server and issues ADR-0160's grant, to a write-scoped window, for a file outside the project root; supersedes ADR-0160 and ADR-0045 in part.

## Notes

`openspec/adr/README.md` marks ADR-0160 and ADR-0045 as superseded by 0212 in part.
