# Release and update integrity

How code gets from this repository onto a machine, what proves it is the right
code on the way, and what an operator checks before and after a release. The
companion [remote-access trust model](./remote-access-trust-model.md) explains
why this matters. **Unknown** means the repository cannot show it.

## Release paths

| Path | Workflow | Publishes | Feeds updates? |
| --- | --- | --- | --- |
| Canonical forge | `.gitea/workflows/trigger-release.yml`, manual | macOS arm64 and Linux x64 Desktop, checksums | No |
| GitHub Stable | `.github/workflows/trigger-release.yml`, manual | macOS, Linux, Windows Desktop; Linux server archives; the `terminay` npm package; dispatches the image | Yes: Desktop and standalone server |
| Nightly | `.github/workflows/nightly.yml` → `.github/workflows/main-prerelease.yml` | rolling prerelease: Desktop (macOS signed and notarized), server archives, image | Yes, Nightly channel |
| Canary | `.github/workflows/canary.yml` → `.github/workflows/main-prerelease.yml` | every push to `main`: Desktop (macOS signed, not notarized), server archives, image | Yes, Canary channel |
| Container image | `.github/workflows/server-image.yml` | GHCR and Docker Hub images | Image tags |

GitHub builds from the mirror of `main`. The mirror repository's protections
decide what reaches it.

## How trust is established

### Source

The Stable and canonical-forge build jobs require the built commit to be the
one the tag names; prerelease jobs require the planned commit, and the image
workflow checks the commit is on the default branch or is a release tag.
Workflows use actions pinned to reviewed commit ids, do not persist checkout
credentials, and install from the lockfile. The WebRTC runtime is a hash-pinned patch set with an
offline rebuild proof on the standalone server build.

### Credentials

| Credential | Held as | Used by |
| --- | --- | --- |
| Apple Developer ID certificate and password | repository secrets on both forges | macOS signing steps |
| Apple app-specific password | secret | notarization; never given to Canary |
| Ed25519 release signing key | GitHub secret; public half a variable and embedded in `apps/terminay-cli/src/verify.ts` | signing server archives only |
| npm | none: trusted publishing by workflow identity, with provenance | `publish-cli` |
| Docker Hub user and token | GitHub secrets; without the token only GHCR is published | image publication |
| Forge and GitHub tokens | the run's own token; jobs that build and upload assets or images hold write scopes, not only the publish job | releases, packages |
| OpenRouter key | secret | release notes; receives commit ids and subjects, changed file names and diff statistics |

Who can read or change a secret, run a release workflow, or push to `main` is
set in forge settings: **unknown** here. Credential preparation is in
[release-credential-bootstrap](../operations/release-credential-bootstrap.md).

### Artifacts, signatures and updates per platform

| | Publisher signature | Provenance | Integrity at download | Update verification |
| --- | --- | --- | --- | --- |
| macOS Desktop | Developer ID, hardened runtime; Stable and Nightly notarized and stapled, Canary signed only | none | `.sha256` beside each asset | SHA-512 from update metadata, then Squirrel.Mac requires the running app's designated requirement |
| Linux AppImage | **none** | none | `.sha256` | SHA-512 from update metadata only |
| Windows installer (GitHub only) | **none (unsigned)** | none | `.sha256` | SHA-512 from update metadata only; no publisher check |
| Linux server archive (x64, arm64) | Ed25519 over the archive | manifest records revision, channel, architecture, version | `.sha256` and `.sig` | the CLI requires both, against its embedded key, on install and upgrade (`apps/terminay-cli/src/verify.ts`) |
| `terminay` npm package | npm registry | npm provenance attestation | registry integrity | chosen by the operator |
| Container image | **none** | BuildKit provenance and SBOM | registry digest | pull by digest; tags move |

A checksum or update digest that sits beside its payload detects corruption and
partial uploads. It does not detect someone who can replace both. Where the
publisher signature is **none**, authenticity rests on HTTPS and on who can
write to the GitHub release.

Desktop updates (`electron/appUpdater.ts`) are configured to read the GitHub
releases of `markwylde/terminay`. No channel moves to an older version by
itself; only an explicit **Install latest** may
([ADR-0117](../../openspec/adr/0117-installing-a-channels-latest-build-may-move-backwards-only-on-explicit-request.md)).
Unpackaged builds do not update in place; Linux
does so only when the AppImage and its folder are writable, and Windows only
from its writable per-user install folder.

The web app is not released from this repository. Its build signs a file list
and `.github/workflows/verify-hosted-app.yml` compares the live app with it
hourly (`scripts/verify-hosted-app.mjs`). That detects a change after the fact.

## Automated checks

These run in CI on every pull request. They read files; none publishes,
signs or reads a secret.

| Invariant | Check |
| --- | --- |
| Actions pinned, checkout credentials not persisted, token policy declared, GitHub release jobs bounded and least-privileged, artifacts verified before publication | `scripts/task20-ci-security.test.mjs` |
| Signing and notarization wired in, update metadata written and attached last | `scripts/release-config.test.mjs` |
| Canary holds no notarization credential | `scripts/hosted-deployment-order.test.mjs` |
| No long-lived npm token | `scripts/release-artifact-build-contract.test.mjs` |
| Canonical-forge release keeps its verification steps and publishes no Windows or GitHub assets | `scripts/forge-release.test.mjs` |
| Canonical-forge release write access confined and bounded; macOS entitlements; update feed agreement; signing-key reach; documentation paths | `scripts/release-assurance.test.mjs` |
| Update metadata matches payload bytes | `scripts/verify-update-metadata.mjs` (at release time) |

## Release checklist

Record a result, the person and the date for each line. If you cannot show it,
write **unknown**; do not tick it.

### Before dispatch

- [ ] CI is green on the exact commit to be released (operator).
- [ ] `npm run test:release-evidence` passes on that commit (also run by the release).
- [ ] The GitHub mirror's `main` is that commit (operator).
- [ ] Changes since the last release to `.gitea/`, `.github/`, `electron-builder.json5`, `build/`, `electron/appUpdater.ts` and `apps/terminay-cli/src/verify.ts` were reviewed (operator).
- [ ] Branch and tag protections, the list of people who can run release workflows or change secrets, and runner access are as intended (operator).
- [ ] The signing certificate is unexpired and the release key is in operator custody (operator).

### From the release run

- [ ] Every job succeeded; macOS signing, team identity, Gatekeeper and notarization steps ran and passed (not skipped).
- [ ] The published asset list is exactly the expected one.
- [ ] Server archives carry `.sha256` and `.sig`, verified after upload.

### After publication, from a machine outside CI

- [ ] Download each asset; verify its `.sha256` (operator).
- [ ] For each server archive, run `node scripts/release-signature.mjs verify <archive> <archive>.sig` with `TERMINAY_RELEASE_SIGNING_PUBLIC_KEY_B64` set to the public key from operator custody, not from the release (operator).
- [ ] macOS: `codesign --verify --deep --strict`, `codesign -dvv` shows the expected Team ID, `spctl --assess --type execute`, `xcrun stapler validate` (operator).
- [ ] Windows and Linux Desktop: record that there is no publisher signature; compare digests with the run's own (operator).
- [ ] Install the previous release and update to this one on each platform (operator).
- [ ] `npm view terminay@<version> dist.attestations` shows provenance from this repository (operator).
- [ ] Record the image digest; `latest` resolves to it on both registries (operator).
- [ ] The latest "Verify Hosted App" run passed (operator).
- [ ] Release notes state no private findings (operator).

### When something fails

Do not replace published bytes. Leave the draft unpublished or publish a new
version. If a credential may be exposed, stop releases and rotate it
deliberately; changing the release key or signing identity changes a trust root
and needs its own decision.

## Related

- [Release update policy](../operations/release-update-policy.md)
- [Release evidence policy](../operations/release-evidence-policy.md)
- [Canonical-forge releases](../operations/canonical-forge-releases.md)
- [Container image releases](../operations/docker-image-release.md)
