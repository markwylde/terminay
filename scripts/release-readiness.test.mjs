import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createReleaseManifest, createSbom, inspectReleaseInputs, writeReleaseEvidence } from './release-readiness.mjs'

test('release evidence is deterministic and records native/runtime provenance', async () => {
  const inputs = await inspectReleaseInputs()
  const first = createSbom(inputs)
  const second = createSbom(inputs)
  assert.deepEqual(first, second)
  const manifest = createReleaseManifest(inputs, first)
  assert.equal(manifest.lockfileVersion, 3)
  assert.ok(manifest.nativePackages.some((name) => name.includes('node-pty')))
	assert.match(manifest.provenance.nativeRuntime, /build-standalone-server-artifact/)
  assert.match(manifest.provenance.webrtcRuntime, /build-secure-werift/)
  assert.ok(manifest.dependencyEvidence.packageCount > 0)
  assert.ok(manifest.dependencyEvidence.integrityCoverage > 0)
  assert.ok(manifest.dependencyEvidence.licenseCoverage > 0)
  assert.equal(manifest.importBoundaryEvidence.violationCount, 0)
  assert.equal(manifest.importBoundaryEvidence.checker, 'scripts/check-workspace-boundaries.mjs')
  assert.match(manifest.importBoundaryEvidence.sha256, /^[a-f0-9]{64}$/u)
  assert.deepEqual(manifest.distribution.channels, ['tag', 'main', 'canary'])
  assert.deepEqual(manifest.distribution.architectures, ['x64', 'arm64'])
  assert.equal(manifest.distribution.archiveNames.tag, 'terminay-server-<version>-linux-<arch>.tar.gz')
  assert.equal(manifest.distribution.archiveNames.main, 'terminay-server-main-linux-<arch>.tar.gz')
  assert.equal(manifest.distribution.archiveNames.canary, 'terminay-server-canary-linux-<arch>.tar.gz')
  assert.equal(manifest.distribution.checksumSuffix, '.sha256')
  assert.equal(manifest.distribution.signatureSuffix, '.sig')
  assert.equal(manifest.distribution.signatureAlgorithm, 'ed25519')
  assert.deepEqual(manifest.distribution.manifest.requiredFields, ['channel', 'revision', 'architecture'])
  const downloaded = first.packages.find((entry) => entry.downloadLocation !== 'NOASSERTION')
  assert.ok(downloaded)
  assert.equal(downloaded.checksums?.[0]?.algorithm, 'SHA512')
  assert.match(downloaded.licenseDeclared, /.+/)
})

test('release evidence writes an SBOM and manifest without timestamps or secrets', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'terminay-release-'))
  try {
    const evidence = await writeReleaseEvidence(process.cwd(), outputDir)
    const sbom = await readFile(join(outputDir, 'sbom.spdx.json'), 'utf8')
    const manifest = await readFile(join(outputDir, 'release-manifest.json'), 'utf8')
    assert.match(sbom, /SPDX-2\.3/)
    assert.match(manifest, /sourceCorrespondence/)
    assert.equal(sbom.includes('OPENROUTER_API_KEY'), false)
    assert.equal(evidence.manifest.sbomSha256.length, 64)
    assert.equal(evidence.manifest.importBoundaryEvidence.violationCount, 0)
  } finally {
    await rm(outputDir, { recursive: true, force: true })
  }
})

test('standalone operations runbook documents paths, network trust, recovery, and foreground supervisors', async () => {
  const runbook = await readFile(join(process.cwd(), 'docs/operations/standalone-server.md'), 'utf8')
  assert.match(runbook, /configuration and paths/i)
  assert.match(runbook, /TERMINAY_DATA_ROOT/)
  assert.match(runbook, /TERMINAY_LOG_SINK/)
  assert.match(runbook, /firewall/i)
  assert.match(runbook, /STUN\/TURN/i)
  assert.match(runbook, /pairing/i)
  assert.match(runbook, /revocation/i)
  assert.match(runbook, /vault/i)
  assert.match(runbook, /backup, restore, upgrades, and incidents/i)
  assert.match(runbook, /systemd/i)
  assert.match(runbook, /launchd/i)
  assert.match(runbook, /foreground/i)
})

// @covers server-runtime-and-protocol: Operational documentation boundary
test('the standalone runbook leads with the daemon installer and carries backup, restore, and incident redaction', async () => {
  const runbook = await readFile(join(process.cwd(), 'docs/operations/standalone-server.md'), 'utf8')
  const install = runbook.indexOf('## Installing and upgrading')
  const daemon = runbook.indexOf('### The `terminay daemon` installer')
  const byHand = runbook.indexOf('### Installing by hand')
  assert.ok(install >= 0 && daemon > install && byHand > daemon, 'the CLI installer comes before the manual fallback')
  assert.match(runbook.slice(install, daemon), /supported install path is the `terminay` command-line installer/u)
  assert.match(runbook.slice(install, daemon), /fallback/u)
  for (const heading of ['## Service-manager examples', '## Network, pairing, and revocation', '## Backup, restore, upgrades, and incidents'])
    assert.ok(runbook.includes(heading), heading)
  const incidents = runbook.slice(runbook.indexOf('## Backup, restore, upgrades, and incidents'))
  assert.match(incidents, /copy the complete data root to a separate\s+backup location/u)
  assert.match(incidents, /Restore\s+to a new data root first/u)
  const redaction = /Remove ([^.]+) before sharing a support bundle/u.exec(incidents)?.[1] ?? ''
  for (const secret of ['pairing URLs', 'device keys', 'vault material', 'terminal output'])
    assert.ok(redaction.includes(secret), `incident redaction names ${secret}`)
})

test('the update policy names the archives, sidecars, signatures, and channels as the install unit', async () => {
  const policy = await readFile(join(process.cwd(), 'docs/operations/release-update-policy.md'), 'utf8')
  assert.match(policy, /install and upgrade unit/i)
  assert.match(policy, /terminay-server-<version>-linux-<arch>\.tar\.gz/)
  assert.match(policy, /terminay-server-main-linux-<arch>\.tar\.gz/)
  assert.match(policy, /terminay-server-canary-linux-<arch>\.tar\.gz/)
  assert.match(policy, /tagged `canary-latest`/)
  assert.match(policy, /\.sha256/)
  assert.match(policy, /Ed25519/)
  assert.match(policy, /## Release channels/)
  assert.match(policy, /`channel`, the built\n`revision` \(commit\), its `architecture`, and its `version`/)
  // A rolling tag named for the default branch makes that ref ambiguous.
  assert.match(policy, /tagged `main-latest`/)
  assert.match(policy, /launcher reports that same version/)
  // The npm pack tarball is no longer published and must not be described as
  // something an operator can install.
  assert.match(policy, /no longer an `npm pack` tarball/)
})

test('release workflow keeps readiness, artifact builds, and hosted publication ordered', async () => {
  const release = await readFile(join(process.cwd(), '.github/workflows/trigger-release.yml'), 'utf8')
  const packageJson = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8'))
  const evidence = packageJson.scripts['test:release-evidence']

  const smokeIndex = release.indexOf('  smoke-test:')
  const releaseIndex = release.indexOf('  release:')
  const binariesIndex = release.indexOf('  build-binaries:')
  const standaloneIndex = release.indexOf('  build-standalone-server:')
  const notesIndex = release.indexOf('  publish-release-notes:')
  assert.ok(smokeIndex >= 0 && smokeIndex < releaseIndex)
  assert.ok(releaseIndex < binariesIndex && binariesIndex < notesIndex)
  assert.ok(releaseIndex < standaloneIndex && standaloneIndex < notesIndex)
  assert.match(release.slice(releaseIndex, binariesIndex), /needs: smoke-test/)
  assert.match(release.slice(binariesIndex, notesIndex), /needs: release/)
  assert.match(release.slice(notesIndex), /needs: \[release, build-binaries, build-standalone-server\]/)
  const standaloneJob = release.slice(standaloneIndex, notesIndex)
  // The archive is assembled in the GNU/Linux floor image by the shared
  // archive script (ADR-0077); its order lives there.
  const archiveBuild = await readFile(join(process.cwd(), 'scripts/build-linux-standalone-archive.sh'), 'utf8')
  const applicationBuild = archiveBuild.indexOf('npm run build:app')
  const webrtcRuntime = archiveBuild.indexOf('node scripts/stage-selected-secure-werift-runtime.mjs')
  const archive = archiveBuild.indexOf('node scripts/build-standalone-server-artifact.mjs')
  assert.ok(applicationBuild >= 0 && webrtcRuntime > applicationBuild && archive > webrtcRuntime,
    'the archive must be assembled from a freshly built application graph and WebRTC runtime')
  const build = standaloneJob.indexOf('sh scripts/build-linux-standalone-archive.sh')
  const probe = standaloneJob.indexOf('node scripts/probe-standalone-server-archive.mjs')
  assert.ok(build >= 0 && probe > build, 'the archive must be probed before publication')
  assert.doesNotMatch(release, /build-web-image|terminay-web|Dockerfile\.web|web-image-integration/)
  assert.match(packageJson.scripts['test:ci'], /test:release-evidence/)
  assert.match(release, /npm run test:release-evidence/)
  assert.match(evidence, /test:release-config/)
  assert.match(evidence, /test:hosted-deployment-order/)
  assert.match(evidence, /test:task20-artifact-contract/)
  assert.match(evidence, /test:release-readiness/)
  assert.match(evidence, /test:standalone-artifact/)
  assert.match(evidence, /test:security-fuzz/)
  assert.match(evidence, /test:security-boundaries/)
  assert.match(evidence, /node scripts\/task20-supply-chain-audit\.mjs/)
})
