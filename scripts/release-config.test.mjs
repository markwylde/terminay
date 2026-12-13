import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import test from 'node:test'
import { EMBEDDED_KEY_SOURCE, assertBundledKeyMatches, assertEmbeddedKeyMatches } from './check-embedded-release-key.mjs'
import { getNextVersion, getReleaseType, incrementVersion } from './release-utils.mjs'

const execFileAsync = promisify(execFile)

test('returns no release when there are zero commits', () => {
  assert.equal(getReleaseType([]), null)
})

test('treats chore commits as patch releases', () => {
  assert.equal(getReleaseType(['chore: refresh packaging metadata']), 'patch')
})

test('treats ignored non-conventional commit subjects as patch releases', () => {
  assert.equal(getReleaseType(['Polish terminal workspace layout']), 'patch')
})

test('keeps feature commits as minor releases', () => {
  assert.equal(getReleaseType(['feat: add popout terminal groups']), 'minor')
})

test('keeps breaking changes as major releases', () => {
  assert.equal(
    getReleaseType([
      'feat!: change session API\n\nBREAKING CHANGE: preload terminal session contracts now require explicit options',
    ]),
    'major',
  )
})

test('bumps versions from an existing tag', () => {
  assert.equal(incrementVersion('1.2.3', 'patch'), '1.2.4')
  assert.equal(incrementVersion('1.2.3', 'minor'), '1.3.0')
  assert.equal(incrementVersion('1.2.3', 'major'), '2.0.0')
})

test('derives the first release from a 0.0.0 baseline when no tag exists', () => {
  assert.equal(
    getNextVersion({
      latestTag: null,
      messages: ['feat: initial release'],
    }),
    '0.1.0',
  )
})

test('derives a patch first release from a 0.0.0 baseline', () => {
  assert.equal(
    getNextVersion({
      latestTag: null,
      messages: ['chore: initial release plumbing'],
    }),
    '0.0.1',
  )
})

test('wires Apple signing secrets into the release workflow', () => {
  const workflow = readFileSync(resolve('.github/workflows/trigger-release.yml'), 'utf8')

  assert.match(
    workflow,
    /uses:\s+apple-actions\/import-codesign-certs@2dbeb2d7c37642111f938c56ef0feb5d51dad55d\s+# v4\.0\.1/,
  )
  assert.doesNotMatch(workflow, /uses:\s+apple-actions\/import-codesign-certs@v4(?:\s|$)/)
  assert.match(workflow, /MACOS_CERTIFICATE_P12/)
  assert.match(workflow, /MACOS_CERTIFICATE_PASSWORD/)
  assert.match(workflow, /APPLE_ID:\s+\$\{\{\s+matrix\.os\s*==\s*'macos-latest'\s*&&\s+vars\.APPLE_ID\s*\|\|\s*''\s+\}\}/)
  assert.match(workflow, /APPLE_APP_SPECIFIC_PASSWORD/)
  assert.match(workflow, /APPLE_TEAM_ID:\s+\$\{\{\s+matrix\.os\s*==\s*'macos-latest'\s*&&\s+vars\.APPLE_TEAM_ID\s*\|\|\s*''\s+\}\}/)
  assert.match(workflow, /CSC_IDENTITY_AUTO_DISCOVERY:\s+\$\{\{\s+matrix\.os\s*==\s*'macos-latest'\s*&&\s*'true'\s*\|\|\s*'false'\s+\}\}/)
  assert.match(workflow, /Refusing to publish an unsigned or unnotarized macOS release/)
  assert.match(workflow, /exit 1/)
  assert.doesNotMatch(workflow, /has_certs/)
  assert.match(workflow, /name:\s+Import Apple signing certificate\n\s+if:\s+matrix\.os == 'macos-latest'/)
})

test('syncs package metadata to the release tag before packaging', () => {
  const workflow = readFileSync(resolve('.github/workflows/trigger-release.yml'), 'utf8')

  assert.match(workflow, /name:\s+Sync package version to release tag/)
  assert.match(workflow, /TARGET_VERSION="\$\{TAG#v\}"/)
  assert.match(workflow, /node scripts\/sync-package-version\.mjs "\$TARGET_VERSION"/)
  assert.doesNotMatch(workflow, /pkg\.version = process\.argv\[1\]/)
})

test('version sync keeps root, standalone server, and CLI package metadata valid and aligned', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'terminay-version-sync-'))
  try {
    await mkdir(join(fixture, 'apps/terminay-server'), { recursive: true })
    await mkdir(join(fixture, 'apps/terminay-cli'), { recursive: true })
    await writeFile(join(fixture, 'package.json'), JSON.stringify({ name: 'terminay', version: '0.0.0' }))
    await writeFile(join(fixture, 'apps/terminay-server/package.json'), JSON.stringify({ name: '@terminay/server', version: '0.0.0' }))
    await writeFile(join(fixture, 'apps/terminay-cli/package.json'), JSON.stringify({ name: 'terminay', version: '0.0.0' }))
    await writeFile(join(fixture, 'package-lock.json'), JSON.stringify({
      name: 'terminay',
      version: '0.0.0',
      packages: {
        '': { name: 'terminay', version: '0.0.0' },
        'apps/terminay-server': { name: '@terminay/server', version: '0.0.0' },
        'apps/terminay-cli': { name: 'terminay', version: '0.0.0' },
      },
    }))

    await execFileAsync(process.execPath, [resolve('scripts/sync-package-version.mjs'), '2.0.0'], { cwd: fixture })
    assert.equal(JSON.parse(await readFile(join(fixture, 'package.json'), 'utf8')).version, '2.0.0')
    assert.equal(JSON.parse(await readFile(join(fixture, 'apps/terminay-server/package.json'), 'utf8')).version, '2.0.0')
    // The published CLI must carry the release version too: it is what
    // `npx terminay@X.Y.Z` resolves.
    assert.equal(JSON.parse(await readFile(join(fixture, 'apps/terminay-cli/package.json'), 'utf8')).version, '2.0.0')
    const lock = JSON.parse(await readFile(join(fixture, 'package-lock.json'), 'utf8'))
    assert.equal(lock.version, '2.0.0')
    assert.equal(lock.packages[''].version, '2.0.0')
    assert.equal(lock.packages['apps/terminay-server'].version, '2.0.0')
    assert.equal(lock.packages['apps/terminay-cli'].version, '2.0.0')
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('release notes prompt requires the exact release diff range', () => {
  const prompt = readFileSync(resolve('.github/prompts/github-create-release.md'), 'utf8')

  assert.match(prompt, /previous-tag-to-target-tag git range/)
  assert.match(prompt, /Do not summarize commits, pull requests, release bodies, or project files from outside the provided range/)
  assert.match(prompt, /Only claim a feature was introduced when the provided commits or diff show that introduction happened in this range/)
})

test('AI release notes generator passes bounded git context to the model', () => {
  const script = readFileSync(resolve('scripts/generate-release-notes.mjs'), 'utf8')

  assert.match(script, /getPreviousTag/)
  assert.match(script, /Git range:/)
  assert.match(script, /Commits in range:/)
  assert.match(script, /Changed files in range:/)
  assert.match(script, /Do not include features, fixes, or dependency updates from earlier releases/)
	assert.match(script, /requestReleaseNotes/)
	assert.doesNotMatch(script, /opencode-ai/)
})

test('optional AI release notes fall back without blocking release artifacts', () => {
  const workflow = readFileSync(resolve('.github/workflows/trigger-release.yml'), 'utf8')

  assert.match(workflow, /name:\s+Generate AI release notes\n\s+id:\s+generate_release_notes/)
  assert.match(workflow, /continue-on-error:\s+true/)
  assert.match(workflow, /name:\s+Use fallback release notes/)
  assert.match(workflow, /steps\.generate_release_notes\.outcome != 'success'/)
  assert.match(workflow, /generate-fallback-release-notes\.mjs/)
  assert.doesNotMatch(workflow, /without AI-assisted release notes/)
})

test('release publication creates the tag through the step-scoped GitHub API token', () => {
  const script = readFileSync(resolve('scripts/create-release.mjs'), 'utf8')

  assert.match(script, /process\.env\.GITHUB_TOKEN \?\? process\.env\.GH_TOKEN/)
  assert.match(script, /target_commitish: targetCommitish/)
  assert.match(script, /const targetCommitish = await run\('git', \['rev-parse', 'HEAD'\]\)/)
  assert.match(script, /const publishedWithGitHubToken = await createGitHubRelease\(tag, targetCommitish\)/)
  assert.match(script, /if \(!publishedWithGitHubToken\) \{\s+await run\('git', \['push', 'origin', tag\]\)\s+\}/)
})

// @covers daemon-cli: Release publication
test('the CLI embeds the release signing key and the check catches a mismatch', async () => {
  const source = await readFile(resolve(EMBEDDED_KEY_SOURCE), 'utf8')

  // The key the repository ships is the key the release variable names.
  const signing =
    'LS0tLS1CRUdJTiBQVUJMSUMgS0VZLS0tLS0KTUNvd0JRWURLMlZ3QXlFQVlDNTJsd09xRmVmTFhDcHY5R2NwbGZNajgvK1FEakExUmg5NXZFWmxMY2c9Ci0tLS0tRU5EIFBVQkxJQyBLRVktLS0tLQo='
  assert.ok(assertEmbeddedKeyMatches(source, signing))

  // A rotated signing key the CLI has not been updated for must fail the
  // release rather than ship a CLI that refuses its own archives.
  const { publicKey } = generateKeyPairSync('ed25519')
  const rotated = Buffer.from(publicKey.export({ type: 'spki', format: 'pem' })).toString('base64')
  assert.throws(() => assertEmbeddedKeyMatches(source, rotated), /is not the release signing key/)

  assert.throws(() => assertEmbeddedKeyMatches(source, ''), /is required/)
  assert.throws(() => assertEmbeddedKeyMatches(source, 'not base64!'), /base64-encoded PEM/)
  assert.throws(() => assertEmbeddedKeyMatches('no key here', signing), /no public key is embedded/)
})

test('the CLI inside the server archive must embed the key the npm package embeds', async () => {
  const source = await readFile(resolve(EMBEDDED_KEY_SOURCE), 'utf8')
  const embedded = /-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/u.exec(source)[0]

  // A bundler may keep the key as a template or write it as an escaped
  // string; either is the same key.
  assert.ok(assertBundledKeyMatches(`const key = \`${embedded}\n\`;`, source))
  assert.ok(assertBundledKeyMatches(`const key = ${JSON.stringify(`${embedded}\n`)};`, source))

  // An archive whose upgrader trusted another key would disagree with the
  // npm package of the same version about which releases are genuine.
  const { publicKey } = generateKeyPairSync('ed25519')
  const other = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  assert.throws(() => assertBundledKeyMatches(`const key = \`${other}\`;`, source), /embeds a different release key/)

  // No key, or two, is not a bundle that can verify anything.
  assert.throws(() => assertBundledKeyMatches('const key = undefined;', source), /does not embed one release key/)
  assert.throws(() => assertBundledKeyMatches(`${embedded}\n${other}`, source), /does not embed one release key/)

  // The release cannot publish an archive that skipped the check: the
  // builder makes it while staging the CLI, and the probe the release runs
  // on the extracted archive makes it again against this commit's source.
  const builder = readFileSync(resolve('scripts/build-standalone-server-artifact.mjs'), 'utf8')
  const staging = readFileSync(resolve('scripts/standalone-cli-bundle.mjs'), 'utf8')
  const probe = readFileSync(resolve('scripts/probe-standalone-server-archive.mjs'), 'utf8')
  assert.match(builder, /await stageArchiveCli\(\{ archiveRoot: root \}\)/)
  assert.match(staging, /assertBundledKeyMatches\(bundle, source\)/)
  assert.match(probe, /assertBundledKeyMatches\(/)
  const workflow = readFileSync(resolve('.github/workflows/trigger-release.yml'), 'utf8')
  const archiveJob = workflow.slice(workflow.indexOf('  build-standalone-server:\n'), workflow.indexOf('  publish-cli:\n'))
  // The job builds through the shared archive script, which runs the builder.
  assert.match(archiveJob, /sh scripts\/build-linux-standalone-archive\.sh/)
  assert.match(readFileSync(resolve('scripts/build-linux-standalone-archive.sh'), 'utf8'), /node scripts\/build-standalone-server-artifact\.mjs/)
  assert.match(archiveJob, /node scripts\/probe-standalone-server-archive\.mjs/)
})

// @covers daemon-cli: Release publication
test('the release workflow publishes the CLI only after the key check passes', () => {
  const workflow = readFileSync(resolve('.github/workflows/trigger-release.yml'), 'utf8')

  const jobStart = workflow.indexOf('  publish-cli:\n')
  assert.ok(jobStart >= 0, 'expected a publish-cli job')
  const job = workflow.slice(jobStart)
  const keyCheck = job.indexOf('scripts/check-embedded-release-key.mjs')
  const publish = job.indexOf('npm publish')
  assert.ok(keyCheck >= 0, 'expected the embedded key check')
  assert.ok(publish > keyCheck, 'the key check must run before npm publish')
  // Publishing after the archives are attached is what makes
  // `npx terminay@X.Y.Z daemon install` able to resolve its own release.
  assert.match(job, /needs: \[release, build-standalone-server\]/)
  assert.match(job, /--provenance/)
  assert.match(job, /--access public/)
})

test('version sync accepts the nightly and canary versions and nothing looser', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'terminay-version-sync-prerelease-'))
  try {
    await mkdir(join(fixture, 'apps/terminay-server'), { recursive: true })
    await mkdir(join(fixture, 'apps/terminay-cli'), { recursive: true })
    for (const path of ['package.json', 'package-lock.json', 'apps/terminay-server/package.json', 'apps/terminay-cli/package.json']) {
      await writeFile(join(fixture, path), JSON.stringify({ name: 'terminay', version: '0.0.0' }))
    }
    const sync = resolve('scripts/sync-package-version.mjs')
    for (const version of ['4.3.0-main.3300.nightly', '4.3.0-main.3312.canary']) {
      await execFileAsync(process.execPath, [sync, version], { cwd: fixture })
      assert.equal(JSON.parse(await readFile(join(fixture, 'package.json'), 'utf8')).version, version)
      assert.equal(JSON.parse(await readFile(join(fixture, 'apps/terminay-cli/package.json'), 'utf8')).version, version)
    }
    for (const invalid of [
      '4.3.0-beta.118',
      '4.3.0-main',
      '4.3.0-main.0.nightly',
      '4.3.0-main.01.canary',
      '4.3.0-main.12',
      '4.3.0-main.12.beta',
      '4.3.0-main.12.nightly.1',
      '4.3.0-rc.1',
      'v4.3.0',
    ]) {
      await assert.rejects(execFileAsync(process.execPath, [sync, invalid], { cwd: fixture }), /Invalid semantic version/)
    }
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('packaging writes update metadata for the GitHub releases and never publishes on its own', () => {
  const builder = readFileSync(resolve('electron-builder.json5'), 'utf8')
  const scripts = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).scripts

  assert.match(builder, /"publish": \{\n\s+"provider": "github",\n\s+"owner": "markwylde",\n\s+"repo": "terminay",\n\s+"releaseType": "release"\n\s+\}/)
  assert.match(builder, /"target": \[\n\s+"dmg",\n\s+"zip"\n\s+\],\n\s+"artifactName": "\$\{productName\}-Mac-\$\{version\}\.\$\{ext\}"/)
  assert.match(builder, /"dmg": \{\n\s+"artifactName": "\$\{productName\}-Mac-\$\{version\}-Installer\.\$\{ext\}",[\s\S]*?"writeUpdateInfo": false\n\s+\}/)
  assert.equal(scripts['build:mac'], 'npm run build:app && electron-builder --mac dmg zip --publish never')
  assert.equal(scripts['build:linux'], 'npm run build:app && electron-builder --linux AppImage --publish never')
  assert.match(scripts.build, /electron-builder --publish never$/)
})

test('stable update metadata reaches the release only after the release notes', () => {
  const workflow = readFileSync(resolve('.github/workflows/trigger-release.yml'), 'utf8')
  const buildJob = workflow.slice(workflow.indexOf('  build-binaries:\n'), workflow.indexOf('  build-standalone-server:\n'))
  const notesJob = workflow.slice(workflow.indexOf('  publish-release-notes:\n'))

  // The build job hands the metadata over as a workflow artifact only.
  assert.match(buildJob, /name: update-metadata-\$\{\{ matrix\.label \}\}/)
  const attach = buildJob.slice(buildJob.indexOf('- name: Attach checksummed binaries to GitHub release'))
  assert.doesNotMatch(attach, /\.yml|metadata/)

  const verify = notesJob.indexOf('node scripts/verify-update-metadata.mjs')
  const edit = notesJob.indexOf('gh release edit "$TAG" --repo "$GH_REPO" --notes-file RELEASE.md')
  const upload = notesJob.indexOf('gh release upload "$TAG" "$METADATA_DIR/latest-mac.yml" "$METADATA_DIR/latest-linux.yml"')
  assert.ok(verify >= 0 && edit > verify && upload > edit, 'metadata is verified, then the notes are edited, then the metadata is attached')
  assert.equal((notesJob.match(/gh release upload/g) ?? []).length, 1)
})
