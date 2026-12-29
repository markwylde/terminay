## Context

The shared file Git adapter authorizes the request, resolves its folder root,
and sends Git a selector relative to that root. It also finds the worktree ID
for a linked folder by matching the server-resolved root in the project's
worktree listing. Git selects the right checkout, but currently resolves the
selector against the bound project root.

## Goals / Non-Goals

Restore the file's diff against the selected worktree's HEAD. Keep the existing
project-relative interpretation of the public Git query.

## Decisions

Pass an explicit worktree path base internally when the file adapter matches
the folder root to a worktree ID. Git resolves the path using the selected
worktree root and checks lexical and canonical containment there. The project
binding remains the authority for selecting a repository and verifying worktree
membership. File requests still use the canonical folder resolver and its
per-file containment check. The protocol accepts no path-base field or
filesystem root.

Inferring the path base from the presence of a worktree ID would also change
the semantics of existing project-relative Git requests that specify their
worktree explicitly.

## Risks / Trade-offs

Project and worktree selectors can name different files. Exercise both in one
repository fixture with distinct edits and a distinct linked-worktree HEAD.
Verify that lexical escapes and symlinks outside the folder are refused. Test
the subfolder project case on a started standalone server to cover host
composition.
