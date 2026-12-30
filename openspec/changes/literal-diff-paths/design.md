## Context

`GitService.diff` receives a repository-relative selector after resolving the authorized project or linked worktree path. The diff command runs from the worktree root. Repository discovery does not use the file selector. Git treats an argument after `--` as a pathspec. When a selector contains brackets, Git can return multiple files and the file Git adapter sends those hunks to one Diff panel.

## Goals / Non-Goals

Use the literal, resolved file path as the selector for the existing working tree comparison with HEAD. Keep worktree-wide requests, the file Git response, and the existing project and worktree authorization checks as they are.

## Decisions

For requests with a resolved path, ask the Git runner to pass Git's global `--literal-pathspecs` option before the `diff` subcommand. For that invocation, the runner disables inherited glob, no-glob and case-insensitive pathspec modes so the explicit literal mode takes effect. Continue passing the validated path after `--` as a single argument. This puts the change at the server's Git invocation boundary, after project and worktree containment checks. Git applies literal matching before producing the patch, so excluded files cannot contribute hunks, binary results, or bytes toward the existing limits. Escaping specific metacharacters would couple the server to Git's pattern grammar, and filtering parsed hunks would still let other files affect query limits.

## Risks / Trade-offs

Git treats global options and subcommand options separately. The real-repository adapter regression verifies option placement and both expected responses. The existing Git service and linked-folder tests cover the related request modes.

## Migration Plan

No data or configuration migration is required.

## Open Questions

None.
