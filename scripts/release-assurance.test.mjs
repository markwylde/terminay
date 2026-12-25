import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'

// Repository configuration a release relies on. These read files only: nothing
// here builds, signs, publishes or reads a secret. Each check is also run
// against a broken copy, so it is known to fail when its invariant does.

const read = (path) => readFileSync(resolve(path), 'utf8')

function jobsOf(workflow) {
  const section = workflow.slice(workflow.indexOf('\njobs:\n') + '\njobs:\n'.length)
  return new Map(
    [...section.matchAll(/^ {2}([a-z][\w-]*):\n([\s\S]*?)(?=^ {2}[a-z][\w-]*:\n|(?![\s\S]))/gmu)]
      .map(([, name, body]) => [name, body]),
  )
}

const RELEASE_WRITERS = ['release', 'build-binaries', 'publish']

function checkForgeRelease(workflow) {
  assert.match(workflow, /^permissions:\n {2}contents: read\n(?! )/mu, 'the default token must be read-only')
  assert.match(workflow, /^ {4}shell: bash -euo pipefail \{0\}$/mu, 'shell steps must fail closed')
  assert.match(workflow, /^ {2}cancel-in-progress: false$/mu, 'a running release must not be cancelled')
  assert.doesNotMatch(workflow, /write-all/u)
  const jobs = jobsOf(workflow)
  assert.ok(jobs.size > 0, 'the workflow must declare jobs')
  for (const [name, body] of jobs) {
    assert.match(body, /^ {4}timeout-minutes: [1-9]\d*$/mu, `${name} must bound its runtime`)
    const writes = [...body.matchAll(/^\s+([a-z-]+): write$/gmu)].map((match) => match[1])
    assert.deepEqual(writes, RELEASE_WRITERS.includes(name) ? ['contents'] : [], `${name} write access`)
  }
}

// @covers release-assurance: Canonical-forge release write access is confined and bounded
test('the canonical-forge release confines write access and bounds every job', () => {
  const workflow = read('.gitea/workflows/trigger-release.yml')
  checkForgeRelease(workflow)
  for (const broken of [
    workflow.replace('contents: read', 'contents: write'),
    workflow.replace('      contents: write\n', '      contents: write\n      packages: write\n'),
    workflow.replace(/^ {4}timeout-minutes: \d+\n/mu, ''),
    workflow.replace('cancel-in-progress: false', 'cancel-in-progress: true'),
  ]) assert.throws(() => checkForgeRelease(broken), assert.AssertionError)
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
  assert.throws(
    () => checkHardening(builder.replace('"hardenedRuntime": true', '"hardenedRuntime": false'), plists),
    assert.AssertionError,
  )
})

function checkUpdateFeed(builder, updater) {
  const publish = /"publish": \{\s+"provider": "github",\s+"owner": "([^"]+)",\s+"repo": "([^"]+)"/u.exec(builder)
  assert.ok(publish, 'packaging must declare a GitHub update feed')
  assert.deepEqual(publish.slice(1), ['markwylde', 'terminay'], 'the feed must be the project repository')
  assert.equal(/const REPOSITORY_OWNER = '([^']+)'/u.exec(updater)?.[1], publish[1])
  assert.equal(/const REPOSITORY_NAME = '([^']+)'/u.exec(updater)?.[1], publish[2])
  assert.doesNotMatch(updater, /http:\/\//u, 'update addresses must use HTTPS')
}

// @covers release-assurance: Desktop updates come from the project's own releases
test('the updater and packaging name one HTTPS update source', () => {
  const builder = read('electron-builder.json5')
  const updater = read('electron/appUpdater.ts')
  checkUpdateFeed(builder, updater)
  assert.throws(
    () => checkUpdateFeed(builder.replace('"owner": "markwylde"', '"owner": "someone"'), updater),
    assert.AssertionError,
  )
  assert.throws(
    () => checkUpdateFeed(builder, updater.replace('https://github.com', 'http://github.com')),
    assert.AssertionError,
  )
})

const PRIVATE_KEY = 'secrets.TERMINAY_RELEASE_SIGNING_PRIVATE_KEY_B64'

function checkSigningKeyReach(name, workflow) {
  assert.doesNotMatch(workflow, /secrets: inherit|toJSON\(secrets\)/u, `${name} must name each secret`)
  for (const [job, body] of jobsOf(workflow)) {
    // A caller of the signing workflow hands the key on; it runs no step.
    if (/^ {4}uses: \.\/\.github\/workflows\/main-prerelease\.yml$/mu.test(body)) continue
    for (const step of body.split(/^(?= {4,6}- )/mu)) {
      if (!step.includes(PRIVATE_KEY)) continue
      assert.match(step, /release-signature\.mjs sign /u, `${name} ${job} gives the signing key to a step that does not sign`)
    }
  }
  const beforeJobs = workflow.slice(0, workflow.indexOf('\njobs:\n'))
  assert.ok(!beforeJobs.includes(PRIVATE_KEY), `${name} must not give every job the signing key`)
}

// @covers release-assurance: The release signing key reaches only signing steps
test('the private release signing key is given only to signing steps', () => {
  const workflows = ['.github/workflows', '.gitea/workflows'].flatMap((directory) =>
    readdirSync(resolve(directory)).filter((file) => /\.ya?ml$/u.test(file)).map((file) => `${directory}/${file}`))
  for (const path of workflows) checkSigningKeyReach(path, read(path))
  const release = read('.github/workflows/trigger-release.yml')
  assert.ok(release.includes(PRIVATE_KEY), 'the release must still sign')
  const leaked = release.replace(
    '      - name: Publish to npm\n',
    `      - name: Publish to npm\n        env:\n          LEAKED: \${{ ${PRIVATE_KEY} }}\n`,
  )
  assert.throws(() => checkSigningKeyReach('broken', leaked), assert.AssertionError)
  const jobWide = release.replace(
    '  publish-cli:\n',
    `  publish-cli:\n    env:\n      LEAKED: \${{ ${PRIVATE_KEY} }}\n`,
  )
  assert.throws(() => checkSigningKeyReach('broken', jobWide), assert.AssertionError)
})

const DOCUMENTS = ['docs/security/remote-access-trust-model.md', 'docs/security/release-integrity.md']
const REPOSITORY_PATH = /^(?:(?:apps|electron|packages|scripts|openspec|docs|src|build|\.github|\.gitea)\/\S+|electron-builder\.json5)$/u

function citedPaths(path, markdown) {
  // Paths that belong to the hosted repository are introduced by its name.
  const local = markdown.replace(/`terminay\.com`:\s*(?:`[^`]+`(?:,\s*)?)+/gu, '')
  return [
    ...[...local.matchAll(/`([^`\n]+)`/gu)].map((match) => match[1]).filter((token) => REPOSITORY_PATH.test(token)),
    ...[...local.matchAll(/\]\((\.[^)#]+)(?:#[^)]*)?\)/gu)].map((match) => resolve(dirname(path), match[1])),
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
  for (const broken of ['see `electron/gone.ts`', 'see [gone](../operations/gone.md)']) {
    assert.throws(() => checkCitedPaths(DOCUMENTS[0], broken), assert.AssertionError)
  }
})
