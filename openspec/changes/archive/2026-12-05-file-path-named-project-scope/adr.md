# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (agent)
- Change: file-path-named-project-scope

## In-Force ADR Context Reviewed

- Highest ADR sequence number: 0181.
- ADR-0011 (trust-boundary model) fixes the project/window boundary this
  resolution serves; validating against the named project's canonical root is
  that boundary, applied without a filesystem scan.
- ADR-0020 (canonicalize a project root once per operation) is why both the path
  and every root are canonical when they are compared; the change relies on that
  guarantee and does not cache a root.
- ADR-0050 (a project reaches its worktrees through server-resolved folder
  roots) governs folder-scoped requests; the no-folder branch is brought into
  line with it, and folder-scoped requests are unchanged.
- ADR-0160 (a file outside the project is read through a terminal-scoped,
  single-file grant) remains in force: the change neither widens the project
  root nor adds a grant, and a path outside the named project still fails
  closed.

## Repository-Level ADRs Created

- None: validating against the project the request names, rather than scanning
  open roots, is a local correctness fix, not a new durable architecture
  decision.

## Notes

The fix is confined to two callers and one new helper in
`electron/serverTerminalAuthority.ts`, and is covered by tests in
`scripts/server-terminal-authority-folders.test.mjs`. The spec delta records the
resolution rule.
