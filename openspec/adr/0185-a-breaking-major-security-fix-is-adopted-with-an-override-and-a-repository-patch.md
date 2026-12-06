# ADR-0185: A security fix in a breaking major is adopted with an override and a repository patch

Status: accepted
Date: 2026-12-06

## Context

ADR-0080 builds the extension installer from `pacote` and `@npmcli/arborist` so that
every installer-dependency advisory can be fixed by an override or a version bump in
this repository. That promise breaks down when the only fixed release of a transitive
package is a new major whose API its dependents do not support yet. `tar@8` and
`glob@14` were that case. The `build-dependency-advisories` change therefore left
`tar <=8.0.1` reachable in the installer's extraction of untrusted tarballs, under a
time-boxed exception.

npm 12's native `patchedDependencies` can patch dependents, but it rewrites the
lockfile as `lockfileVersion: 4`, which GitHub's dependency graph and Dependabot do
not read. The repository relies on them to report advisories.

## Decision

1. When an advisory's only fix is a breaking major that a dependent has not adopted,
   the repository forces the fixed version with a root `override` and adapts each
   incompatible dependent with a unified diff under `patches/<name>@<version>.patch`.
   It does not defer the advisory, and it does not take an upstream prerelease for
   the purpose.
2. A repository script applies the patches during every install, from the root
   `postinstall`. It patches every installed copy of the named version and applies
   hunks with exact context. It fails the install when a patch is stale, doesn't
   apply, or reaches outside its package, and it is idempotent. The lockfile stays at
   the version Dependabot reads.
3. A patch keeps the dependent's behaviour and changes only the calls into the new
   API. Any security property the old call path gave, such as reading a stream to the
   end so an integrity check runs, is kept explicitly.
4. A patch is removed in the change that moves its package to an upstream release
   that supports the fixed major.
5. Every install of the lockfile sees `patches/` and the patch script. Docker builds
   that copy manifests before `npm ci` copy both, and patch files count towards any
   dependency-cache key. A lockfile floor test keeps the vulnerable versions from
   returning.
6. Dependency lifecycle scripts run before the root `postinstall`, so no install
   may depend on a patched package doing the patched work before then. Where one
   would, the install avoids that code path, as Linux installs do by giving native
   builds local Node headers.

## Consequences

- ADR-0080's "fixed by an override or a version bump" holds for breaking-major fixes
  too, and the audit carries no deferred advisories. This ends the
  `build-dependency-advisories` exception.
- The repository carries small diffs against upstream code until upstream catches up.
  A Dependabot bump of a patched package fails CI until the patch is ported or
  dropped.
- Installing with `--ignore-scripts` leaves dependents unpatched. AGENTS.md already
  forbids it, and unpatched code fails loudly against the new major.

## Evidence

- [tar8-glob14-adoption.md](./evidence/tar8-glob14-adoption.md)
