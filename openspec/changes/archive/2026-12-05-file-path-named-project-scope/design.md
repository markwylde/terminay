## Context

`ServerTerminalAuthority` keeps the canonical root of every open project in
`fileProjectRoots`, a `Map<projectId, root>`. Two file operations, `getFileDiff`
and `saveSparseFile`, need to confirm that a path belongs to the project the
request names. They do it by calling `projectForPath`, which scans the whole map
and returns the first root that contains the path.

That search is the wrong shape. Two facts make it ambiguous:

- **Roots may be nested.** A checkout inside another project's tree means two
  open roots contain the same path.
- **Roots may be equal.** A shared default root — `$HOME` for projects started
  without a root — lets two projects hold the same canonical root.

`getFileDiff` names a `projectId` and its scope already carries that project's
server-resolved root. `saveSparseFile` names a `projectRoot`. In both cases the
request, not a filesystem scan, decides which project the file belongs to. The
folder branch of each operation already validates against the folder's own
server-resolved root for exactly this reason.

The path is canonical when it reaches the check: it comes from
`CanonicalProjectPathResolver` (ADR-0020), or from `realpath` for an absolute
request. Each root was canonicalized by the same resolver at registration, so
neither side has a trailing separator except the filesystem root `/`.

## Goals / Non-Goals

**Goals:**

- A file request is validated against the canonical root of the project the
  request names, so a nested or overlapping root never changes the answer.
- A project whose canonical root is `/` contains every path, so its files
  resolve instead of failing closed.
- A path outside the named project's root keeps failing closed.

**Non-Goals:**

- Making a path exclusive to the deepest project that contains it. A project may
  still read and diff a file beneath a nested project it also contains; that
  file is within the named project's scope.
- Preventing or forbidding nested or overlapping project roots.
- Changing folder-scoped requests, which already validate against the folder's
  server-resolved root (ADR-0050).
- Adding a grant or any bypass for a path outside every project (ADR-0160).

## Decisions

**Validate against the named project's root; do not search.** `getFileDiff`
uses the root already resolved into its scope, and `saveSparseFile` confirms the
root the client names is an open project's root and contains the path. The id,
not the filesystem, decides ownership, so there is no ordering, no tie, and no
deepest/widest ambiguity. `projectForPath` is removed.

**One containment helper, with a separator-ending root as the case.** Compare a
path to a root with:

```ts
function isPathWithin(path: string, root: string): boolean {
    const candidate = sep === '\\' ? path.toLowerCase() : path;
    const base = sep === '\\' ? root.toLowerCase() : root;
    const prefix = base.endsWith(sep) ? base : `${base}${sep}`;
    return candidate === base || candidate.startsWith(prefix);
}
```

A root that already ends with the separator — `/`, or `C:\` on Windows — is used
as its own prefix, and Windows paths compare without case, as the filesystem
does. This mirrors `isWithin()` in
`packages/server-core/src/fileService/pathResolver.ts`, and it replaces the
`${root}${sep}` test in all three places that had it. The reported `/` case is
one instance of the separator-ending root; a Windows drive root is the other.

Alternative rejected: **choose the longest matching prefix** (the issue's
suggestion). It makes a file owned by the deepest project only, so a project
that contains a nested project can no longer open files under it, contradicting
"validate the path against the exact project" in the spec. Two projects sharing
one root also stay order-dependent. Fixing the search still leaves a rule the
request cannot express.

Alternative rejected: **sort roots by length and return the first match.**
Same ambiguity, plus a sort on every registration.

## Risks / Trade-offs

- [A project can now read a file that also lies beneath another open project]
  → intended: the file is within the project the request named, and both are the
  same user and server, so nothing new is exposed.
- [A project whose canonical root is `/` now accepts reads and sparse writes
  anywhere beneath it, as the spec intends; before this fix such a project
  matched nothing] → opening a project at `/` makes the whole filesystem that
  project's scope for a connected client. The no-folder save is still bound to
  an open project's root, and the caller must already hold the server connection,
  so this is the deliberate meaning of a `/` root rather than a new bypass.
- [Removing `projectForPath` touches both callers] → each caller replaces a
  search and an id/root comparison with a single containment check against a
  root it already has, so the net code is smaller and easier to read.
