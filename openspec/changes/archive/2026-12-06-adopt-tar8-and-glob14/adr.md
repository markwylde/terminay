# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: Claude (Opus 5.5)
- Change: adopt-tar8-and-glob14

## In-Force ADR Context Reviewed

- openspec/adr/0080-extension-installer-is-built-from-npm-libraries.md - in force (supersedes 0078). Its consequence that installer-dependency advisories are fixed by an override or bump is the commitment this change restores for `tar`; the installer stays on `pacote` + `@npmcli/arborist`.
- openspec/adr/0078-pinned-node-runtime-baseline-on-npm-12-2-1.md - superseded by 0080; its npm 12.2.1 pin (carried into 0080) is why native `patchedDependencies` was considered, and rejected because it moves the lockfile to v4.
- openspec/adr/0011-security-trust-boundary-model.md - the trust boundary the installer's untrusted-archive extraction is reviewed against; the patch keeps integrity verification and tar@8 hardens path containment.

## Repository-Level ADRs Created

- openspec/adr/0185-a-breaking-major-security-fix-is-adopted-with-an-override-and-a-repository-patch.md - a breaking-major security fix is forced with an override and its dependents adapted with exact-context repository patches applied by a strict postinstall script (lockfile stays Dependabot-readable) rather than deferred; patches preserve security properties, reach every install lane, and are dropped when upstream catches up. Ends the `build-dependency-advisories` exception.

## Notes

ADR-0080 is not superseded: ADR-0185 extends how its override-or-bump consequence is met.
