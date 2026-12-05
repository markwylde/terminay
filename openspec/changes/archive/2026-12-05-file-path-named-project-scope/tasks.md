## 1. Reproduce

- [x] 1.1 Add tests to `scripts/server-terminal-authority-folders.test.mjs`: with an
  enclosing project registered before a nested one, a `file.get-git-diff` and a
  `file.save-sparse` naming the nested project resolve to the nested project's
  root, the same path named through the enclosing project resolves against the
  enclosing root, a save naming an unregistered root is rejected, a diff naming
  the nested project for a file in the enclosing project is rejected, and a
  project rooted at `/` resolves a file beneath it. Verified: on unchanged code
  the two tests fail — the nested case with `Error: file diff target is outside
  the connected project`, the `/` case with `Error: file path is outside the
  connected workspace` — and the command and output are recorded in the pull
  request's "Reproduction" section.

## 2. Fix

- [x] 2.1 Add `isPathWithin(path, root)`: a root that already ends with the
  separator (`/`, or `C:\` on Windows) is its own prefix, and Windows paths
  compare without case. Verified by 1.1.
- [x] 2.2 `getFileDiff` validates the canonical path against the named project's
  server-resolved scope root (`isPathWithin`) instead of calling
  `projectForPath`, and derives `relativePath` and `repoRoot` from that root.
  Verified by 1.1 (the named project is accepted, a path outside it is refused).
- [x] 2.3 `saveSparseFile`'s no-folder branch requires the client-named root to be
  an open project's root (`isOpenProjectRoot`) and the path to lie within it
  (`isPathWithin`); its folder branch uses the same helper. Verified by 1.1's
  `file.save-sparse` cases (nested root accepted, enclosing root accepted,
  unregistered root refused, path outside the named root refused).
- [x] 2.4 Remove the now-unused `projectForPath`.

## 3. Verify

- [x] 3.1 `node --test --test-force-exit --test-timeout=120000 scripts/server-terminal-authority-folders.test.mjs`
  passes, so no folder-wiring behaviour regressed.
- [x] 3.2 `npm run test:linked-folders` passes.
- [x] 3.3 `npx tsc --noEmit` and `npm run lint` pass.
- [x] 3.4 `openspec validate file-path-named-project-scope` passes, and
  `openspec validate --all` reports no new failure from this change.
