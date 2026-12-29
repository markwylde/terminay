# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Change: recognize-bare-linked-worktrees

## In-Force ADR Context Reviewed

- `openspec/adr/0011-security-trust-boundary-model.md` requires canonical paths and opaque worktree IDs to be revalidated at mutation time.
- `openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md` places the Git operation on the project-owning server.
- `openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md` confines worktree access to the project's own repository.

## Repository-Level ADRs Created

None. The Git service classifies worktrees within the existing ownership and mutation boundaries.
