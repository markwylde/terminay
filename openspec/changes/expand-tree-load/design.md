## Context

`FolderPanel` keeps its tree in React state. A load effect keyed on the root,
project, clients, and a refresh nonce owns the whole-tree load and a monotonic
`treeLoadRequestRef` that marks the current tree load; each directory expansion
issues its own `listDirectoryNodes` call and merges the result into whatever
tree is current with `upsertDirectoryNode`. The expansion merge was not tied to
the load that issued it, and it always overwrote a directory's children. Both
are renderer-only ordering faults. No server, protocol, persistence, security,
or architectural boundary is crossed: the tree is renderer-local state derived
from server reads the renderer is already authorized to make.

## Goals / Non-Goals

**Goals:**

- A directory listing that resolves or fails after its tree load was replaced
  must not affect the newer tree.
- Re-expanding a folder that already has loaded children must keep them.
- Keep the change inside `FolderPanel`; no new state machine or dependency.

**Non-Goals:**

- Changing when the tree is reloaded, how the server lists directories, or the
  tree's rendering.
- Refreshing a folder's contents on re-expand. A person can still use Refresh
  to reload the whole tree.

## Decisions

- **Capture `treeLoadRequestRef.current` when an expansion starts and compare
  it before merging, on both the resolve and reject paths.** The ref already
  identifies the current tree load; a refresh or a move to another folder bumps
  it. Reusing it is the smallest correct fence and matches the root load's
  existing check. An alternative was a per-node request token, but the whole
  tree is replaced together, so a tree-load id is sufficient.
- **In the resolve merge, leave a directory whose `childrenLoaded` is already
  true untouched.** This makes re-expansion idempotent for the children already
  on screen. The guard lives in the same updater as the merge, so it cannot
  race with a concurrent load of the same node. The listing is still issued and
  its result discarded; deciding to skip it would need a synchronous read of
  the tree (for example a ref mirroring `treeRoot`), and the merge guard is
  enough to protect the outcome. The guard is inside the expand handler only, so
  a future watch-driven or refresh-driven listing is not affected by it.
- **Leave the error path's guard as a `childrenLoaded` check too.** A superseded
  expansion must not surface a stale load error, and a re-expanded loaded folder
  must not gain one.

## Risks / Trade-offs

- A folder whose contents changed on disk keeps its older children when
  re-expanded until a refresh. This is the behaviour the issue asks for, and
  Refresh remains the explicit way to reload.
- The listing for a re-expanded folder is still issued and discarded. It is a
  small, bounded cost and avoids adding a synchronous read of the tree.
- The browser-harness test (`scripts/folder-tab-expand-load.test.mjs`) is run
  locally, like the repo's other browser-harness scripts: the CI fast gate has
  no browser. The same behaviour is expressed in the capability spec.
