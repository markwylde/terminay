import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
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
  // Publishing after the archives are public is what makes
  // `npx terminay@X.Y.Z daemon install` able to resolve its own release.
  assert.match(job, /needs: \[release, publish-release-notes\]/)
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
  const edit = notesJob.indexOf('bash scripts/stable-release-draft.sh notes RELEASE.md')
  const upload = notesJob.indexOf('bash scripts/stable-release-draft.sh upload "$METADATA_DIR/latest-mac.yml" "$METADATA_DIR/latest-linux.yml"')
  assert.ok(verify >= 0 && edit > verify && upload > edit, 'metadata is verified, then the notes are edited, then the metadata is attached')
  assert.equal((notesJob.match(/stable-release-draft\.sh upload/g) ?? []).length, 1)
})

async function stableReleaseFixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'terminay-stable-release-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const git = async (...args) => (await execFileAsync('git', args, { cwd })).stdout.trim()
  await git('init', '-q')
  await git('-c', 'user.name=Release Test', '-c', 'user.email=release@example.test', 'commit', '-qm', 'fix: prepare release', '--allow-empty')
  const requestLog = join(cwd, 'release-requests.jsonl')
  const output = join(cwd, 'github-output')
  const mockPath = join(cwd, 'mock-github.mjs')
  await writeFile(mockPath, `
    import { appendFileSync } from 'node:fs'
    globalThis.fetch = async (url, { method, body, headers }) => {
      if (headers.Authorization !== 'Bearer stub') throw new Error('Missing GitHub authentication')
      const { pathname, searchParams } = new URL(url)
      const request = body === undefined ? null : JSON.parse(body)
      appendFileSync(process.env.RELEASE_REQUEST_LOG, JSON.stringify({ method, pathname, request }) + '\\n')
      if (method === 'GET' && pathname.endsWith('/releases')) {
        if (process.env.MOCK_LIST_FAILURE === 'true') return new Response(null, { status: 503 })
        const page = Number(searchParams.get('page'))
        return Response.json(JSON.parse(process.env.MOCK_RELEASE_PAGES)[page - 1] ?? [])
      }
      if (method === 'POST' && pathname.endsWith('/git/refs')) {
        return Response.json({ ref: request.ref, object: { sha: request.sha, type: 'commit' } }, { status: 201 })
      }
      if (method !== 'POST' || !pathname.endsWith('/releases')) throw new Error('Unexpected GitHub request: ' + pathname)
      return Response.json({ id: 1, ...request }, { status: 201 })
    }
  `)
  const script = resolve('scripts/create-release.mjs')
  const run = async ({ pages = [[]], fail = false, local = false, token = 'stub', alternateToken = '' } = {}) => {
    await writeFile(requestLog, '')
    await writeFile(output, '')
    await execFileAsync(process.execPath, ['--import', mockPath, script], {
      cwd,
      env: {
        ...process.env,
        GITHUB_TOKEN: local ? '' : token,
        GH_TOKEN: alternateToken,
        GITHUB_ACTIONS: local ? 'false' : 'true',
        GITHUB_REPOSITORY: 'test/terminay',
        GITHUB_OUTPUT: local ? '' : output,
        RELEASE_REQUEST_LOG: requestLog,
        MOCK_RELEASE_PAGES: JSON.stringify(pages),
        MOCK_LIST_FAILURE: String(fail),
      },
    })
    return {
      output: await readFile(output, 'utf8'),
      requests: (await readFile(requestLog, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line)),
    }
  }
  return { cwd, git, run }
}

// @covers server-runtime-and-protocol: Stable release publication waits for verified assets
test('starting a stable release creates a draft before any assets exist', async (t) => {
  const { git, run } = await stableReleaseFixture(t)
  const source = await git('rev-parse', 'HEAD')
  const { output, requests } = await run()
  const writes = requests.filter(({ method }) => method === 'POST')
  assert.deepEqual(writes.map(({ pathname }) => pathname), ['/repos/test/terminay/git/refs', '/repos/test/terminay/releases'])
  assert.deepEqual(writes[0].request, { ref: 'refs/tags/v0.0.1', sha: source })
  const request = writes[1].request
  assert.equal(request.tag_name, 'v0.0.1')
  assert.equal(request.target_commitish, source)
  assert.equal(request.draft, true, 'the release must stay private while its assets are missing')
  assert.equal(await git('rev-parse', 'v0.0.1^{commit}'), source)
  assert.equal(output, 'tag=v0.0.1\nno_release=false\n')
})

// @covers server-runtime-and-protocol: Stable release publication waits for verified assets
test('stable release retries resume the highest canonical tag, or skip a public release', async (t) => {
  const { cwd, git, run } = await stableReleaseFixture(t)
  const draft = { tag_name: 'v1.10.0', draft: true, prerelease: false }
  await git('tag', 'v1.9.0')
  await git('-c', 'user.name=Release Test', '-c', 'user.email=release@example.test', 'tag', '-a', 'v1.10.0', '-m', 'Stable')
  await git('tag', 'v2.0.0-rc.1')
  await git('tag', 'v02.0.0')
  await git('remote', 'add', 'origin', '.')
  const missing = await run()
  assert.deepEqual(missing.requests.filter(({ method }) => method === 'POST').map(({ pathname }) => pathname),
    ['/repos/test/terminay/releases'])
  assert.equal(missing.output, 'tag=v1.10.0\nno_release=false\n')

  const firstPage = Array.from({ length: 100 }, (_, i) => ({ tag_name: `v0.0.${i}`, draft: false }))
  const resumed = await run({ pages: [firstPage, [draft]] })
  assert.deepEqual(resumed.requests.map(({ method }) => method), ['GET', 'GET'])
  assert.equal(resumed.output, 'tag=v1.10.0\nno_release=false\n')
  await assert.rejects(run({ pages: [[draft, ...firstPage.slice(1)], [draft]] }), /Multiple GitHub releases use v1\.10\.0/u)
  await assert.rejects(run({ pages: [[{ ...draft, prerelease: true }]] }), /Conflicting GitHub release/u)
  await assert.rejects(run({ fail: true }), /failed \(503\)/u)

  const published = await run({ pages: [[{ ...draft, draft: false }]] })
  assert.deepEqual(published.requests.map(({ method }) => method), ['GET'])
  assert.equal(published.output, 'no_release=true\n')

  const movedOrigin = join(cwd, 'moved.git')
  const otherCommit = await git('-c', 'user.name=Release Test', '-c', 'user.email=release@example.test',
    'commit-tree', 'HEAD^{tree}', '-m', 'different release source')
  await git('init', '-q', '--bare', movedOrigin)
  await git('remote', 'set-url', 'origin', movedOrigin)
  await git('push', 'origin', `${otherCommit}:refs/tags/v1.10.0`)
  await assert.rejects(run({ pages: [[draft]] }), /GitHub tag v1\.10\.0 does not resolve to the release source/u)
  await git('remote', 'set-url', 'origin', '.')

  await git('-c', 'user.name=Release Test', '-c', 'user.email=release@example.test', 'commit', '-qm', 'fix: next release', '--allow-empty')
  await git('tag', 'v1.10.1')
  await git('checkout', '-q', '--detach', 'v1.10.0')
  const superseded = await run()
  assert.deepEqual(superseded.requests, [])
  assert.equal(superseded.output, 'no_release=true\n')
})

test('release preparation requires CI credentials and accepts GH_TOKEN when GITHUB_TOKEN is empty', async (t) => {
  const { git, run } = await stableReleaseFixture(t)
  await assert.rejects(run({ token: '' }), /requires a token and GITHUB_REPOSITORY/u)
  assert.equal(await git('tag', '--list'), '')
  const { output } = await run({ token: '', alternateToken: 'stub' })
  assert.equal(output, 'tag=v0.0.1\nno_release=false\n')
  await assert.rejects(run({ token: '' }), /requires a token and GITHUB_REPOSITORY/u)
})

test('local release command still pushes only the tag when there is no GitHub token', async (t) => {
  const { cwd, git, run } = await stableReleaseFixture(t)
  const origin = join(cwd, 'origin.git')
  await git('init', '-q', '--bare', origin)
  await git('remote', 'add', 'origin', origin)
  const { requests } = await run({ local: true })
  assert.deepEqual(requests, [])
  assert.match(await git('ls-remote', '--tags', 'origin'), /refs\/tags\/v0\.0\.1$/u)
  assert.deepEqual((await run({ local: true })).requests, [])
})

function releaseWorkflowStep(workflow, name) {
  const start = workflow.indexOf(`      - name: ${name}\n`)
  assert.ok(start >= 0, `missing release step: ${name}`)
  const step = workflow.slice(start).split(/\n(?: {6}- name:| {2}[a-z-]+:\n)/u, 1)[0]
  const run = step.slice(step.indexOf('        run: ') + '        run: '.length)
  return run.startsWith('|\n') ? run.slice(2).replace(/^ {10}/gmu, '') : run
}

// @covers server-runtime-and-protocol: Stable release publication waits for verified assets
test('stable publication checks metadata read-back, the commit, draft state, and version order', async (t) => {
  const { cwd, git } = await stableReleaseFixture(t)
  const tag = 'v1.10.0'
  const source = await git('rev-parse', 'HEAD')
  await git('-c', 'user.name=Release Test', '-c', 'user.email=release@example.test', 'tag', '-a', tag, '-m', 'Stable')
  await git('tag', 'v1.9.0')
  await git('tag', 'v2.0.0-rc.1')
  await git('remote', 'add', 'origin', '.')
  const gh = join(cwd, 'gh')
  const log = join(cwd, 'gh-log')
  const drafts = join(cwd, 'draft-assets')
  const metadataDir = join(cwd, 'metadata')
  await mkdir(drafts)
  await mkdir(metadataDir)
  await writeFile(gh, `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$MOCK_GH_LOG"
case "$2" in
  view)
    if [[ "$*" = *isDraft* ]]; then
      [[ "\${!#}" = '.isDraft == true and .isPrerelease == false' ]]
      if [[ "$MOCK_IS_DRAFT" = true && "$MOCK_IS_PRERELEASE" = false ]]; then
        printf 'true\\n'
      else
        printf 'false\\n'
      fi
    else
      for asset in "$MOCK_DRAFT_ASSETS"/*; do basename "$asset"; done
    fi
    ;;
  download) cp "$MOCK_DRAFT_ASSETS/$9" "$7/$9" ;;
  upload|edit) ;;
  *) exit 1 ;;
esac
`)
  await chmod(gh, 0o755)
  const script = resolve('scripts/stable-release-draft.sh')
  const workflow = await readFile(resolve('.github/workflows/trigger-release.yml'), 'utf8')
  const verification = 'Verify the attached update metadata'
  const publish = 'Publish verified stable release as latest'
  assert.ok(workflow.indexOf(verification) < workflow.indexOf(publish))
  const verifyThenPublish = [
    releaseWorkflowStep(workflow, verification),
    releaseWorkflowStep(workflow, publish).replace('scripts/stable-release-draft.sh', JSON.stringify(script)),
  ].join('\n')
  const metadata = ['latest-mac.yml', 'latest-linux.yml', 'latest.yml']
  const payload = 'test-payload.zip'
  await writeFile(join(drafts, payload), 'payload')
  for (const name of metadata) {
    await writeFile(join(drafts, name), 'fresh bytes')
    await writeFile(join(metadataDir, name), 'fresh bytes')
  }
  const run = async (body, env = {}) => {
    await writeFile(log, '')
    return execFileAsync('bash', ['-euo', 'pipefail', '-c', body], {
      cwd,
      env: {
        ...process.env,
        PATH: `${cwd}:${process.env.PATH}`,
        TAG: tag,
        GH_REPO: 'test/terminay',
        EXPECTED_COMMIT: source,
        METADATA_DIR: metadataDir,
        MOCK_GH_LOG: log,
        MOCK_DRAFT_ASSETS: drafts,
        MOCK_IS_DRAFT: 'true',
        MOCK_IS_PRERELEASE: 'false',
        ...env,
      },
    })
  }

  const draftWrite = (operation) => `bash "${script}" ${operation}`
  await run(draftWrite('upload latest.yml'))
  assert.match(await readFile(log, 'utf8'), /release upload v1\.10\.0 latest\.yml --repo test\/terminay --clobber/u)
  await run(draftWrite('notes RELEASE.md'))
  assert.match(await readFile(log, 'utf8'), /release edit v1\.10\.0 --repo test\/terminay --notes-file RELEASE\.md/u)
  const operations = ['upload latest.yml', 'notes RELEASE.md', 'publish']
  for (const operation of operations) {
    await assert.rejects(run(draftWrite(operation), { MOCK_IS_DRAFT: 'false' }), /Expected a stable draft/u)
    await assert.rejects(run(draftWrite(operation), { MOCK_IS_PRERELEASE: 'true' }), /Expected a stable draft/u)
    await assert.rejects(run(draftWrite(operation), { EXPECTED_COMMIT: '0'.repeat(40) }), /Expected v1\.10\.0 to be the newest stable tag/u)
    assert.doesNotMatch(await readFile(log, 'utf8'), /release (upload|edit)/u)
  }

  // The workflow shares its per-job runner temp across inventory and verification.
  const runPublication = async (env) => {
    const runnerTemp = await mkdtemp(join(cwd, 'publish-'))
    await writeFile(join(runnerTemp, 'expected-release-payloads'), `${payload}\n`)
    return run(verifyThenPublish, { RUNNER_TEMP: runnerTemp, ...env })
  }
  await writeFile(join(drafts, 'latest.yml'), 'stale bytes')
  await assert.rejects(runPublication())
  assert.doesNotMatch(await readFile(log, 'utf8'), /release edit/u)
  await writeFile(join(drafts, 'latest.yml'), 'fresh bytes')

  await writeFile(join(drafts, 'unexpected.yml'), 'other bytes')
  await assert.rejects(runPublication())
  assert.doesNotMatch(await readFile(log, 'utf8'), /release edit/u)
  await rename(join(drafts, 'unexpected.yml'), join(cwd, 'unexpected.yml'))

  await git('tag', '-f', tag, source)
  await runPublication()
  const successful = await readFile(log, 'utf8')
  assert.equal((successful.match(/release download/gu) ?? []).length, 3)
  assert.match(successful, /release edit v1\.10\.0 --repo test\/terminay --draft=false --latest/u)

  await git('tag', 'v1.11.0')
  for (const operation of operations) {
    await assert.rejects(run(draftWrite(operation)), /Expected v1\.10\.0 to be the newest stable tag/u)
    assert.doesNotMatch(await readFile(log, 'utf8'), /release (upload|edit)/u)
  }
})
