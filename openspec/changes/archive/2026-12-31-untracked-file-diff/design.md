## Context

The shared file adapter treats a successful diff as evidence that Git tracks the file. A successful empty patch can also describe a path that is absent from the index and HEAD. The file viewer already uses the tracking flag to choose Text and explain why Diff is disabled.

## Goals / Non-Goals

- Classify a file by its selected worktree and preserve the existing structured patch, including staged additions and bounded results.
- Reuse the existing file protocol and presentation.

## Decisions

- For file projection requests with a successful Git command and empty patch output, use a bounded Git index lookup for the resolved literal path. Run it from the same worktree as the diff, through the same runner, with the same cancellation signal. Nonempty patches, bounded diffs, and unavailable Git results use the existing projection.
- Check the specific path and use the index of the selected worktree. This handles staged additions and worktree-specific staging without enumerating repository status or asking the renderer for Git state.
- Keep authorization in the shared file adapter and discovery and path resolution in the Git service. Use the Git service's tracking answer in the existing `isTracked` field. Return an operation error if the new lookup fails or exceeds its bound.

## Risks / Trade-offs

- An empty path-specific file diff needs one additional Git command. The command uses the existing output bound and runs only for the file projection when the patch is empty.
- The worktree can change between commands. Check the index on each request so the next diff reflects the new state.
