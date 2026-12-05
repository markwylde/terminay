## Context

`npm audit` on `main` (lockfile materialized by the pinned npm 12.2.1) reports 19
advisories: 8 low, 7 moderate, 4 high. The high and moderate ones are `tar`
(`<=8.0.1`) and `glob` (`<=14.0.5`); the rest are `electron-builder` /
`app-builder-lib` chains that exist only because they depend on those two, plus a
`minimatch` cache-key advisory and a `tuf-js` chain of lows.

Commit `b07e3885` moved `@terminay/server-core` to `tar@8.0.4` (adapting
`tar.create`'s web `ReadableStream` in `socketDriver`) and raised the `glob` override
to `14.0.7`, but pinned `tar@7` for the packages that still need tar 7's stream API.

**The security boundary this crosses.** ADR-0080 (in force, supersedes ADR-0078) makes
the extension installer `@npmcli/arborist` + `pacote` with the installer's whole tree in
the lockfile and reachable by `overrides`, and it requires an advisory in any installer
dependency to be fixed by an override or version bump. That installer extracts
untrusted registry packages and uploaded archives on the server filesystem:
`installerWorker.ts` runs `Arborist.reify`, which calls `pacote`'s `#extract`, which
calls `tar.x`. So the `tar` advisories are reachable in that runtime path, not only at
build time. ADR-0011's trust-boundary model is the contract this touches: untrusted
archive content reaching the server filesystem. The installer reduces the blast radius
with a bounded child process, a scrubbed environment, public npmjs only, scripts
disabled, and a deadline, but does not remove it.

## Goals / Non-Goals

**Goals:**
- Clear every advisory a non-breaking bump can clear.
- Keep the lockfile materializable by the pinned npm and every consumer's declared
  ranges intact.
- Record the remaining advisories as a deliberate, explicit exception against ADR-0080.

**Non-Goals:**
- Forcing `tar@8` or `glob@14` through overrides. Both are breaking for the current
  toolchain and fail CI (see Decisions).
- Any product, protocol, renderer or server behaviour change.

## Decisions

**1. Apply `npm audit fix` without `--force`.** It clears the four low advisories in
the `tuf-js` chain. `--force` is rejected: it installs `electron-builder@26.18.0`
outside the declared range and does not remove the `tar`/`glob` findings.

**2. Raise the `minimatch` override from `11.0.8` to `11.0.10`.** This clears the
`minimatch@11.0.6–11.0.9` advisory (GHSA-3924-r96c-gp9w) and `@npmcli/arborist`,
staying within `minimatch` 11.

**3. Leave the `tar` and `glob` overrides at their fixed major and record an explicit
ADR-0080 exception.** `tar@8` made `extract` async-only, and `x` is an alias for
`extract`, so `pacote/lib/fetcher.js`'s `tarball.pipe(tar.x(...))` — the installer's
runtime extraction path — throws. `pacote/lib/dir.js`'s `tar.c(...).on(...).pipe(...)`
also breaks, but that path is used only by test fixtures (the installer sets
`allowDirectory: 'none'`). `node-gyp` does not run in the installer (`ignoreScripts:
true`). `glob@14` is rejected because `@electron/asar` 3.4.1 calls `promisify(glob)`
(the callback API glob 9 removed) and `rimraf` 2.6.3 (via `temp` →
`electron-winstaller`) uses `glob@7`. Alternative considered: a `tar@8` override
scoped to `pacote` — rejected because it would still leave `node-gyp` and
`app-builder-lib` on `tar@7`, so the audit would not clear, and because it has not
been proven against the fetcher.js stream path.

## Risks / Trade-offs

- [Residual `tar` advisories are reachable in the extension installer's extraction
  path] → They are symlink/linkpath escapes: a crafted archive can write outside its
  extraction directory as the server user. The sterile child process, disabled scripts
  and deadline bound execution, not the write, and uploaded archives bypass the
  public-npmjs restriction; nothing in the installer prevents the write itself. The
  user choosing what to install is the only real containment. Recorded as an explicit
  ADR-0080 exception in `adr.md` and the evidence file; #785 stays open until upstream
  accepts `tar@8`.
- [Residual `glob` advisories are build-time only] → `@electron/asar` and `rimraf`
  run only under `electron-builder`; #785 covers it.
- [A future `npm audit fix` reopens the low findings] → Accepted; they are
  non-breaking to re-apply.

## Migration Plan

None. The change only moves a patch version of build tooling inside the existing
`minimatch` override; `npm ci` reproduces the same tree from the lockfile.

## Open Questions

The deferral diverges from ADR-0080's consequence that installer-dependency advisories
are fixed by an override or bump. This change records that as an explicit, time-boxed
exception rather than superseding ADR-0080, because the installer decision itself is
unchanged and the exception is temporary. It must be re-reviewed by **2027-03-05** or
when `pacote`, `node-gyp` or `app-builder-lib` accept `tar@8`, whichever comes first; if
the deferral still stands then, record a superseding ADR.

No regression fixture yet proves the installer refuses a symlink-escape archive on
`tar@7.5.24`; measuring how much of the residual risk is real is a follow-up for #785.
