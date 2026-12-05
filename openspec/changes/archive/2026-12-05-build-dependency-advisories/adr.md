# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: DeepSeek (OpenCode)
- Change: build-dependency-advisories

## In-Force ADR Context Reviewed

- openspec/adr/0080-extension-installer-is-built-from-npm-libraries.md - in force, supersedes ADR-0078. Builds the extension installer from `pacote` + `@npmcli/arborist` so every installer dependency is reachable by `overrides`, and requires an installer-dependency advisory to be fixed by an override or version bump. The deferral in this change diverges from that consequence and is recorded below as an explicit exception.
- openspec/adr/0078-pinned-node-runtime-toolchain-and-compile-targets-on-npm-12-2-1.md - superseded by ADR-0080; reviewed for the toolchain pin and the history of installer advisory exceptions.
- openspec/adr/0011-security-trust-boundary-model.md - the trust-boundary contract the installer's untrusted-archive extraction is reviewed against.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

**Explicit ADR-0080 exception.** ADR-0080's consequences say an advisory in any
installer dependency is fixed by an override or version bump. This change does not fix
the `tar` advisory, because the only fix is `tar@8`, a breaking major: `tar@8` made
`extract` async-only, and `pacote/lib/fetcher.js` does `tarball.pipe(tar.x(...))` — the
installer's own runtime extraction path. The advisory is a symlink/linkpath escape, so
a crafted archive can write outside its extraction directory as the server user; the
sterile child process, disabled scripts and deadline bound execution, not the write,
and uploaded archives bypass the public-npmjs restriction. It is recorded here and in
`openspec/adr/evidence/tar-glob-build-advisories.md`, and #785 stays open. The exception
is time-boxed: re-review by **2027-03-05** or when `pacote`, `node-gyp` or
`app-builder-lib` accept `tar@8`, whichever comes first, and record a superseding ADR
if it still stands. No durable ADR is created now because the installer decision is
unchanged and the exception is temporary.
