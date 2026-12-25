import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { dump, load } from 'js-yaml'

// Repository configuration a release relies on. These read files only: nothing
// here builds, signs, publishes or reads a secret. Each check is also run
// against a broken copy, so it is known to fail when its invariant does.

const read = (path) => readFileSync(resolve(path), 'utf8')

const RELEASE_WRITERS = ['release', 'build-binaries', 'publish']
const FAIL_CLOSED = 'bash -euo pipefail {0}'

function checkForgeRelease(source) {
  const workflow = load(source)
  assert.deepEqual(workflow.permissions, { contents: 'read' }, 'the default token must be read-only')
  assert.equal(workflow.defaults?.run?.shell, FAIL_CLOSED, 'shell steps must fail closed')
  assert.equal(workflow.concurrency?.['cancel-in-progress'], false, 'a running release must not be cancelled')
  const jobs = Object.entries(workflow.jobs ?? {})
  assert.ok(jobs.length > 0, 'the workflow must declare jobs')
  for (const [name, job] of jobs) {
    assert.ok(Number.isInteger(job['timeout-minutes']) && job['timeout-minutes'] > 0, `${name} must bound its runtime`)
    assert.equal(job.defaults, undefined, `${name} must not replace the shell`)
    for (const step of job.steps ?? []) assert.equal(step.shell, undefined, `${name} must not replace the shell`)
    if (RELEASE_WRITERS.includes(name)) assert.deepEqual(job.permissions, { contents: 'write' }, `${name} write access`)
    else assert.equal(job.permissions, undefined, `${name} must inherit the read-only token`)
  }
}

function edited(source, change) {
  const workflow = load(source)
  change(workflow)
  return dump(workflow, { lineWidth: -1 })
}

// @covers release-assurance: Canonical-forge release write access is confined and bounded
test('the canonical-forge release confines write access and bounds every job', () => {
  const source = read('.gitea/workflows/trigger-release.yml')
  checkForgeRelease(source)
  for (const change of [
    (w) => { w.permissions.contents = 'write' },
    (w) => { w.jobs['build-binaries'].permissions.packages = 'write' },
    (w) => { w.jobs.notify = { 'runs-on': 'ubuntu-latest', steps: [] } },
    (w) => { delete w.jobs.publish['timeout-minutes'] },
    (w) => { w.jobs.publish.steps[0].shell = 'sh' },
    (w) => { delete w.defaults },
    (w) => { w.jobs.release.permissions = 'write-all' },
    (w) => { w.concurrency['cancel-in-progress'] = true },
  ]) assert.throws(() => checkForgeRelease(edited(source, change)), assert.AssertionError)
})

const ENTITLEMENTS = [
  'com.apple.security.cs.allow-jit',
  'com.apple.security.cs.allow-unsigned-executable-memory',
  'com.apple.security.cs.disable-library-validation',
  'com.apple.security.device.audio-input',
]

function checkHardening(builder, plists) {
  assert.match(builder, /"hardenedRuntime": true,/u, 'the hardened runtime must be on')
  assert.match(builder, /"entitlements": "build\/entitlements\.mac\.plist",/u)
  assert.match(builder, /"entitlementsInherit": "build\/entitlements\.mac\.inherit\.plist",/u)
  for (const plist of plists) {
    const keys = [...plist.matchAll(/<key>([^<]+)<\/key>/gu)].map((match) => match[1])
    assert.deepEqual(keys.sort(), ENTITLEMENTS, 'entitlements must be the reviewed set')
  }
}

// @covers release-assurance: macOS hardening matches the reviewed set
test('macOS packaging keeps the hardened runtime and the reviewed entitlements', () => {
  const builder = read('electron-builder.json5')
  const plists = [read('build/entitlements.mac.plist'), read('build/entitlements.mac.inherit.plist')]
  checkHardening(builder, plists)
  const added = plists[0].replace('<dict>', '<dict><key>com.apple.security.get-task-allow</key><true/>')
  assert.throws(() => checkHardening(builder, [added, plists[1]]), assert.AssertionError)
  assert.throws(() => checkHardening(builder, [plists[0], plists[1].replace('<key>com.apple.security.cs.allow-jit</key>', '')]), assert.AssertionError)
  assert.throws(
    () => checkHardening(builder.replace('"hardenedRuntime": true', '"hardenedRuntime": false'), plists),
    assert.AssertionError,
  )
})

const PROJECT_URL = /^https:\/\/(?:github\.com|api\.github\.com\/repos)\/\$\{REPOSITORY_OWNER\}\/\$\{REPOSITORY_NAME\}\//u

function checkUpdateFeed(builder, updater) {
  assert.equal([...builder.matchAll(/"publish"\s*:/gu)].length, 1, 'packaging must declare one update feed')
  const publish = /"publish": \{\s+"provider": "github",\s+"owner": "([^"]+)",\s+"repo": "([^"]+)"/u.exec(builder)
  assert.ok(publish, 'packaging must declare a GitHub update feed')
  assert.deepEqual(publish.slice(1), ['markwylde', 'terminay'], 'the feed must be the project repository')
  assert.equal(/const REPOSITORY_OWNER = '([^']+)'/u.exec(updater)?.[1], 'markwylde')
  assert.equal(/const REPOSITORY_NAME = '([^']+)'/u.exec(updater)?.[1], 'terminay')
  for (const [url] of updater.matchAll(/https?:\/\/[^'"`\s]+/gu)) {
    assert.match(url, PROJECT_URL, `${url} is not an HTTPS address of the project repository`)
  }
  for (const [, value] of updater.matchAll(/^\s+owner: ([^,\n]+),/gmu)) assert.equal(value, 'REPOSITORY_OWNER')
  for (const [, value] of updater.matchAll(/^\s+repo: ([^,\n]+),/gmu)) assert.equal(value, 'REPOSITORY_NAME')
}

// @covers release-assurance: Desktop updates come from the project's own releases
test('the updater and packaging name one HTTPS update source', () => {
  const builder = read('electron-builder.json5')
  const updater = read('electron/appUpdater.ts')
  checkUpdateFeed(builder, updater)
  for (const [brokenBuilder, brokenUpdater] of [
    [builder.replace('"owner": "markwylde"', '"owner": "someone"'), updater],
    [builder.replace('"mac": {', '"mac": {\n    "publish": null,'), updater],
    [builder, updater.replace('https://github.com', 'http://github.com')],
    [builder, updater.replace('owner: REPOSITORY_OWNER,', "owner: 'someone',")],
    [builder, `${updater}\nconst OTHER = 'https://updates.example/'\n`],
  ]) assert.throws(() => checkUpdateFeed(brokenBuilder, brokenUpdater), assert.AssertionError)
})

const PRIVATE_KEY = 'secrets.TERMINAY_RELEASE_SIGNING_PRIVATE_KEY_B64'
const SIGNING_WORKFLOW = './.github/workflows/main-prerelease.yml'
const holdsKey = (value) => JSON.stringify(value ?? null).includes(PRIVATE_KEY)

function checkSigningKeyReach(name, source) {
  assert.doesNotMatch(source, /toJSON\(secrets\)/u, `${name} must name each secret`)
  const { jobs = {}, ...workflow } = load(source)
  assert.ok(!holdsKey(workflow), `${name} must not give every job the signing key`)
  for (const [id, job] of Object.entries(jobs)) {
    assert.notEqual(job.secrets, 'inherit', `${name} ${id} must name each secret`)
    const { steps = [], ...rest } = job
    // A caller of the signing workflow hands the key on; it runs no step.
    if (job.uses === SIGNING_WORKFLOW) delete rest.secrets
    assert.ok(!holdsKey(rest), `${name} ${id} must not give the whole job the signing key`)
    for (const step of steps.filter(holdsKey)) {
      assert.match(step.run ?? '', /release-signature\.mjs sign /u, `${name} ${id} gives the signing key to a step that does not sign`)
    }
  }
}

// @covers release-assurance: The release signing key reaches only signing steps
test('the private release signing key is given only to signing steps', () => {
  const workflows = ['.github/workflows', '.gitea/workflows'].flatMap((directory) =>
    readdirSync(resolve(directory)).filter((file) => /\.ya?ml$/u.test(file)).map((file) => `${directory}/${file}`))
  for (const path of workflows) checkSigningKeyReach(path, read(path))
  const release = read('.github/workflows/trigger-release.yml')
  assert.ok(release.includes(PRIVATE_KEY), 'the release must still sign')
  const leak = { LEAKED: `\${{ ${PRIVATE_KEY} }}` }
  for (const change of [
    (w) => { w.jobs['publish-cli'].steps.at(-1).env = leak },
    (w) => { w.jobs['publish-cli'].env = leak },
    (w) => { w.env = leak },
    (w) => { w.jobs['publish-cli'].steps.at(-1).run = 'echo ${{ toJSON(secrets) }}' },
    (w) => { w.jobs['publish-cli'].secrets = 'inherit' },
  ]) assert.throws(() => checkSigningKeyReach('broken', edited(release, change)), assert.AssertionError)
})

const DOCUMENTS = ['docs/security/remote-access-trust-model.md', 'docs/security/release-integrity.md']
const REPOSITORY_PATH = /^(?:(?:apps|build|docker|docs|e2e|electron|extensions|packages|public|openspec|scripts|src|vendor|\.github|\.gitea)\/\S+|Dockerfile|electron-builder\.json5|package\.json)$/u

function citedPaths(path, markdown) {
  return [
    // A span may be a path, or a command that names one.
    ...[...markdown.matchAll(/`([^`\n]+)`/gu)].flatMap((match) => match[1].split(' ')).filter((word) => REPOSITORY_PATH.test(word)),
    ...[...markdown.matchAll(/\]\((?![a-z]+:|#)([^)#]+)(?:#[^)]*)?\)/gu)].map((match) => resolve(dirname(path), match[1])),
  ]
}

function checkCitedPaths(path, markdown) {
  const cited = citedPaths(path, markdown)
  assert.ok(cited.length > 0, `${path} must cite the repository`)
  assert.deepEqual(cited.filter((target) => !existsSync(resolve(target))), [], `${path} cites missing files`)
}

// @covers release-assurance: Security documentation names files that exist
test('every file the security documentation cites exists', () => {
  for (const path of DOCUMENTS) checkCitedPaths(path, read(path))
  for (const broken of ['see `electron/gone.ts`', 'see [gone](../operations/gone.md)', 'see [gone](gone.md)', 'see `extensions/gone/index.ts`', 'run `node scripts/gone.mjs verify`']) {
    assert.throws(() => checkCitedPaths(DOCUMENTS[0], broken), assert.AssertionError)
  }
})
