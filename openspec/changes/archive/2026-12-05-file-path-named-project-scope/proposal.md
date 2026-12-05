## Why

When one open project's root is nested inside another's — a checkout inside
another project's tree — file operations fail as "outside the connected
project" (#767). A diff or save in the inner project resolves the path to the
*outer* project, whose id does not match the request, so the server rejects it.
A project whose canonical root is the filesystem root (`/`) is worse still: its
files can never be resolved at all.

The cause is `ServerTerminalAuthority.projectForPath`, which maps a canonical
path back to a project by scanning **every** open project's root in registration
order and returning the first that contains the path:

```ts
for (const [projectId, root] of this.fileProjectRoots) {
    if (path === root || path.startsWith(`${root}${sep}`))
        return { projectId, root };
}
```

Two defects follow:

- **Order, not the request.** When the enclosing project is registered first,
  every path beneath the nested project matches it first, so the inner project's
  own files resolve to the outer project and are rejected by the id check. Which
  project wins depends on the order projects were opened.
- **A root of `/` never matches.** `${root}${sep}` is `//`, so a normal path
  such as `/etc/hosts` does not start with it and falls through to the throw.

The same `${root}${sep}` test appears in the two callers' own containment
checks, so a `/`-rooted project stays broken even after `projectForPath` is
fixed.

## What Changes

- A file request validates the path against the canonical root of the project
  the request names, never against whichever open project happens to contain it
  first. `getFileDiff` already holds the named project's server-resolved root;
  `saveSparseFile` verifies the root the client names is an open project's root
  and contains the path.
- The global search, `projectForPath`, is removed. It is the wrong abstraction:
  several open roots can contain one path, and the request, not the filesystem,
  decides which project a file belongs to.
- Containment is tested with one helper that treats a root of the filesystem
  root (`/`) as containing every path, replacing the `${root}${sep}` test in all
  three places.
- A path outside the named project's canonical root still fails closed.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `file-viewer`: strengthens "Path validation against project scope" so a path
  is validated against the canonical root of the project the request names, and a
  project rooted at `/` contains every path.

## Impact

- `electron/serverTerminalAuthority.ts`: `getFileDiff`, `saveSparseFile`, a new
  `isPathWithin` helper, and the removal of `projectForPath`.
- `scripts/server-terminal-authority-folders.test.mjs`, already run by
  `npm run smoke` through `npm run test:linked-folders`.
- No protocol, persistence or UI change. Which project a request names, and the
  rule that the path must lie within that project, are unchanged.
