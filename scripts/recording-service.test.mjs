import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const {
  MAX_RECORDING_CHUNK_BYTES,
  TerminalRecordingService,
} = await importBundled('../electron/recording/service.ts')
const { writeRecordedTerminalInput } = await importBundled('../electron/recording/inputBoundary.ts')
const { defaultTerminalSettings } = await importBundled('../src/terminalSettings.ts')
const { runDesktopShutdown } = await importBundled('../electron/desktopShutdown.ts')
const { recordingLifecycleForExitReason } = await importBundled('../packages/server-core/src/recordingService/lifecycle.ts')

function createHarness(home, initialRoot, overrides = {}) {
  const settings = {
    ...defaultTerminalSettings,
    recording: {
      ...defaultTerminalSettings.recording,
      captureInput: false,
      directory: initialRoot,
      ...overrides,
    },
  }
  const options = {
    getHomePath: () => home,
    getLibraryIndexPath: () => join(home, 'library', 'recording-roots.json'),
    getSettings: () => settings,
  }
  return { options, service: new TerminalRecordingService(options), settings }
}

/** The recording's files. Call it once the cast's stream has opened or closed,
 * so the cast is known to be on disk. */
async function findRecordingFiles(root, recordingId) {
  const dateDirectories = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
  for (const directory of dateDirectories) {
    const base = join(root, directory.name, recordingId)
    try {
      await stat(`${base}.cast`)
      return { cast: `${base}.cast`, metadata: `${base}.json` }
    } catch {
      // Not in this date directory.
    }
  }
  throw new Error(`Recording files not found for ${recordingId}`)
}

/** Stops a recording and resolves once its cast stream has closed, which is
 * when everything the recording wrote is on disk. */
async function stop(service, sessionId, ...finalizeArguments) {
  const active = service.activeRecordings.get(sessionId)
  assert.ok(active)
  const closed = once(active.stream, 'close')
  const state = service.finalize(sessionId, ...finalizeArguments)
  await closed
  return state
}

/** Ends a recording the way a crash does: its descriptor closes with whatever
 * was written, and nothing finalizes its sidecar. */
async function abandon(service, sessionId) {
  const active = service.activeRecordings.get(sessionId)
  assert.ok(active)
  const closed = once(active.stream, 'close')
  active.stream.end()
  await closed
}

function assertPathFree(value) {
  const serialized = JSON.stringify(value)
  assert.doesNotMatch(serialized, /castPath|metadataPath/)
  assert.doesNotMatch(serialized, /\/(?:Users|home|tmp|private)\//)
}

// @covers recording: Recording folder access
test("Desktop startup preserves a shared recording folder's permissions", { skip: process.platform === 'win32' }, async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-desktop-recording-permissions-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = join(home, 'shared')
  await mkdir(root)
  await chmod(root, 0o775)

  const { service } = createHarness(home, root)
  assert.equal(((await stat(root)).mode & 0o777).toString(8), '775')
  assert.deepEqual(await service.listRecordings(), [])
  assert.equal(((await stat(root)).mode & 0o777).toString(8), '775')
})

// @covers recording: Recording folder access
test("Desktop recording start preserves a shared recording folder's permissions", { skip: process.platform === 'win32' }, async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-desktop-recording-permissions-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = join(home, 'shared')
  await mkdir(root)
  await chmod(root, 0o775)
  const { service, settings } = createHarness(home, join(home, 'initial'))
  settings.recording.directory = root

  const started = service.start('shared-folder')
  await stop(service, 'shared-folder')
  const files = await findRecordingFiles(root, started.recordingId)
  assert.equal(((await stat(root)).mode & 0o777).toString(8), '775')
  assert.equal((await stat(dirname(files.cast))).mode & 0o777, 0o700)
})

// @covers recording: Recording folder access
test('Desktop refuses a date directory that resolves outside its recording root', { skip: process.platform === 'win32' }, async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 22, 12) })
  const home = await mkdtemp(join(tmpdir(), 'terminay-desktop-recording-date-link-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = join(home, 'recordings')
  const outside = join(home, 'outside')
  await mkdir(root)
  await mkdir(outside)
  await chmod(outside, 0o775)
  await symlink(outside, join(root, '2026-12-22'))
  const { service } = createHarness(home, root)

  assert.throws(() => service.start('outside-root'), /outside the recording root/)
  assert.deepEqual(await readdir(outside), [])
  assert.equal((await stat(outside)).mode & 0o777, 0o775)
})

// @covers recording: Capture lifecycle boundaries
test('the shared input boundary records and writes each authorized payload exactly once', () => {
  const recorded = []
  const written = []
  writeRecordedTerminalInput(
    { appendInput: (sessionId, data) => recorded.push({ data, sessionId }) },
    'remote-or-local-session',
    'payload',
    (data) => written.push(data),
  )
  assert.deepEqual(recorded, [{ data: 'payload', sessionId: 'remote-or-local-session' }])
  assert.deepEqual(written, ['payload'])
})

// @covers recording: Recording file format
// @covers recording: Recording storage layout
test('public DTOs are opaque-id-only while persisted files are private and completed atomically', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-contract-'))
  const root = join(home, 'recordings')
  try {
    const { service, settings } = createHarness(home, root, { captureInput: true, sensitiveInputPolicy: 'mask' })
    const started = service.start('session-one', { cwd: join(home, 'project'), shell: '/bin/zsh', title: 'Shell' })
    assertPathFree(started)
    service.appendOutput('session-one', 'Password: ')
    service.appendInput('session-one', 'secret\n')
    const stopped = await stop(service, 'session-one', 7, 15)
    assertPathFree(stopped)

    const files = await findRecordingFiles(root, started.recordingId)
    const cast = await readFile(files.cast, 'utf8')
    const metadata = JSON.parse(await readFile(files.metadata, 'utf8'))
    assert.equal(metadata.version, 2)
    assert.equal(metadata.recordingState, 'completed')
    assert.equal(metadata.signal, 15)
    assert.equal(metadata.relativeCastPath.includes(home), false)
    assert.equal('castPath' in metadata, false)
    assert.equal(cast.includes('secret'), false)
    assert.equal(cast.includes('******'), true)
    assert.equal((await stat(root)).mode & 0o777, 0o700)
    assert.equal((await stat(files.cast)).mode & 0o777, 0o600)
    assert.equal((await stat(files.metadata)).mode & 0o777, 0o600)
    assert.equal((await readdir(join(root, (await readdir(root))[0]))).some((name) => name.endsWith('.tmp')), false)

    const [listed] = await service.listRecordings()
    assertPathFree(listed)
    assert.equal(listed.cwdLabel, 'project')
    assert.equal(listed.shellName, 'zsh')
    assert.equal(listed.recordingState, 'completed')
    assert.equal(listed.signal, 15)

    let content = ''
    let start = 0
    for (;;) {
      const chunk = await service.readRecordingChunk({ recordingId: listed.recordingId, start, maxBytes: 256 })
      content += chunk.content
      start = chunk.nextOffset
      if (chunk.eof) break
    }
    assert.equal(content, cast)
    await assert.rejects(
      service.readRecordingChunk({ recordingId: listed.recordingId, maxBytes: MAX_RECORDING_CHUNK_BYTES + 1 }),
      /chunk size/i,
    )
    settings.recording.captureInput = false
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Input recording consent
test('the live input toggle affects only later events', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-toggle-'))
  const root = join(home, 'recordings')
  try {
    const { service, settings } = createHarness(home, root)
    const started = service.start('session-toggle')
    service.appendInput('session-toggle', 'before-off')
    settings.recording.captureInput = true
    service.appendInput('session-toggle', 'captured')
    settings.recording.captureInput = false
    service.appendInput('session-toggle', 'after-off')
    settings.recording.captureInput = true
    service.appendInput('session-toggle', 'captured-later')
    await stop(service, 'session-toggle')
    const cast = await readFile((await findRecordingFiles(root, started.recordingId)).cast, 'utf8')
    assert.equal(cast.includes('before-off'), false)
    assert.equal(cast.includes('captured'), true)
    assert.equal(cast.includes('after-off'), false)
    assert.equal(cast.includes('captured-later'), true)
    const [listed] = await service.listRecordings()
    assert.equal(listed.capturedInput, true)
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Storage safety and recovery
test('startup recovery marks orphaned recordings interrupted and retains old configured roots', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-recovery-'))
  const firstRoot = join(home, 'first')
  const secondRoot = join(home, 'second')
  try {
    const harness = createHarness(home, firstRoot)
    const orphan = harness.service.start('orphan')
    harness.service.appendOutput('orphan', 'survives restart')
    await abandon(harness.service, 'orphan')

    harness.settings.recording.directory = secondRoot
    const restarted = new TerminalRecordingService(harness.options)
    const recovered = await restarted.listRecordings()
    assert.equal(recovered.some((item) => item.recordingId === orphan.recordingId && item.recordingState === 'interrupted'), true)

    const second = restarted.start('second-root')
    restarted.appendOutput('second-root', 'new root')
    restarted.finalize('second-root')
    const acrossRoots = await restarted.listRecordings()
    assert.deepEqual(new Set(acrossRoots.map((item) => item.recordingId)), new Set([orphan.recordingId, second.recordingId]))
    assertPathFree(acrossRoots)
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Storage safety and recovery
// @covers recording: Recording folder access
test('startup recovery preserves an incomplete cast created before its sidecar', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-orphan-cast-'))
  const root = join(home, 'recordings')
  const dateDirectory = join(root, '2026-07-27')
  const recordingId = '00000000-0000-4000-8000-000000000001'
  try {
    await mkdir(dateDirectory, { recursive: true })
    if (process.platform !== 'win32') await chmod(dateDirectory, 0o775)
    await writeFile(join(dateDirectory, `${recordingId}.cast`), '')
    const { service } = createHarness(home, root)
    const [recovered] = await service.listRecordings()
    assert.equal(recovered.recordingId, recordingId)
    assert.equal(recovered.recordingState, 'interrupted')
    assert.equal(recovered.castAvailable, true)
    assert.equal(recovered.title, 'Incomplete terminal recording')
    const metadata = JSON.parse(await readFile(join(dateDirectory, `${recordingId}.json`), 'utf8'))
    assert.equal(metadata.recordingId, recordingId)
    assert.equal(metadata.recordingState, 'interrupted')
    assert.equal(metadata.endedAt !== null, true)
    if (process.platform !== 'win32') assert.equal((await stat(dateDirectory)).mode & 0o777, 0o775)
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Recording roots touch only recording files
test('startup and listing leave a JSON file with no sibling cast byte-for-byte unchanged (#1036)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-foreign-json-'))
  const root = join(home, 'recordings')
  const nested = join(root, 'project')
  const packageJson = join(nested, 'package.json')
  const original = '{\n  "name": "not-a-recording",\n  "recordingState": "recording"\n}\n'
  try {
    await mkdir(nested, { recursive: true })
    await writeFile(packageJson, original)
    const { service } = createHarness(home, root)
    assert.equal(await readFile(packageJson, 'utf8'), original, 'startup rewrote a JSON file that has no sibling .cast')
    const listed = await service.listRecordings()
    assert.deepEqual(listed, [])
    assert.equal(await readFile(packageJson, 'utf8'), original, 'listing rewrote a JSON file that has no sibling .cast')
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

test('an older-format sidecar beside its cast is still upgraded and listed (#1036)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-older-sidecar-'))
  const root = join(home, 'recordings')
  const dateDirectory = join(root, '2026-01-02')
  const castPath = join(dateDirectory, 'older-recording.cast')
  const metadataPath = join(dateDirectory, 'older-recording.json')
  try {
    await mkdir(dateDirectory, { recursive: true })
    await writeFile(castPath, `${JSON.stringify({ version: 2, width: 80, height: 24, timestamp: 1767312000 })}\n[0.1,"o","hi"]\n`)
    await writeFile(metadataPath, JSON.stringify({ castPath, title: 'Older recording', recordingState: 'completed', startedAt: '2026-01-02T00:00:00.000Z' }))
    const { service } = createHarness(home, root)
    const listed = await service.listRecordings()
    const item = listed.find((entry) => entry.title === 'Older recording')
    assert.ok(item, 'the older-format recording is listed')
    assert.equal(item.castAvailable, true)
    const upgraded = JSON.parse(await readFile(metadataPath, 'utf8'))
    assert.equal(upgraded.version, 2)
    assert.equal(upgraded.relativeCastPath, join('2026-01-02', 'older-recording.cast'))
    assert.equal(upgraded.castPath, undefined)
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Timeline resilience to bad data
test('a complete sidecar whose cast is missing is listed unavailable and recovered as interrupted (#1036)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-castless-sidecar-'))
  const root = join(home, 'recordings')
  const dateDirectory = join(root, '2026-01-03')
  const recordingId = '00000000-0000-4000-8000-000000001036'
  const metadataPath = join(dateDirectory, `${recordingId}.json`)
  try {
    await mkdir(dateDirectory, { recursive: true })
    await writeFile(metadataPath, JSON.stringify({
      version: 2,
      recordingId,
      relativeCastPath: join('2026-01-03', `${recordingId}.cast`),
      recordingState: 'recording',
      startedAt: '2026-01-03T00:00:00.000Z',
      title: 'Crashed before its cast',
    }))
    const { service } = createHarness(home, root)
    const [item] = await service.listRecordings()
    assert.equal(item?.recordingId, recordingId)
    assert.equal(item.castAvailable, false)
    assert.equal(item.recordingState, 'interrupted')
    const metadata = JSON.parse(await readFile(metadataPath, 'utf8'))
    assert.equal(metadata.recordingState, 'interrupted')
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

test('a server-format sidecar is listed but never rewritten, with or without its cast (#1036)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-server-sidecar-'))
  const root = join(home, 'recordings')
  const dateDirectory = join(root, '2026-01-04')
  const castless = '00000000-0000-4000-8000-000000000301'
  const withCast = '00000000-0000-4000-8000-000000000302'
  const sidecar = (recordingId) => `${JSON.stringify({
    version: 3,
    recordingId,
    serverId: 'server-a',
    relativeCastPath: join('2026-01-04', `${recordingId}.cast`),
    recordingState: 'recording',
    startedAt: '2026-01-04T00:00:00.000Z',
    title: `Server ${recordingId.slice(-3)}`,
  }, null, 2)}\n`
  try {
    await mkdir(dateDirectory, { recursive: true })
    await writeFile(join(dateDirectory, `${castless}.json`), sidecar(castless))
    await writeFile(join(dateDirectory, `${withCast}.json`), sidecar(withCast))
    await writeFile(join(dateDirectory, `${withCast}.cast`), `${JSON.stringify({ version: 2, width: 80, height: 24, timestamp: 1767484800 })}\n`)
    const { service } = createHarness(home, root)
    const listed = new Map((await service.listRecordings()).map((item) => [item.recordingId, item]))
    assert.equal(listed.get(castless)?.castAvailable, false)
    assert.equal(listed.get(castless)?.recordingState, 'interrupted')
    assert.equal(listed.get(withCast)?.castAvailable, true)
    assert.equal(await readFile(join(dateDirectory, `${castless}.json`), 'utf8'), sidecar(castless))
    assert.equal(await readFile(join(dateDirectory, `${withCast}.json`), 'utf8'), sidecar(withCast))
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Recording roots touch only recording files
test('a cast-less JSON with an unusable cast path, or beside a directory named like a cast, is untouched (#1036)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-not-sidecars-'))
  const root = join(home, 'recordings')
  const files = new Map()
  const id = (n) => `00000000-0000-4000-8000-00000000000${n}`
  const candidates = [
    ['empty.json', { version: 2, recordingId: id(1), relativeCastPath: '', recordingState: 'recording' }],
    ['absolute.json', { version: 2, recordingId: id(2), relativeCastPath: '/etc/passwd.cast', recordingState: 'recording' }],
    ['escaping.json', { version: 2, recordingId: id(3), relativeCastPath: '../outside.cast', recordingState: 'recording' }],
    ['not-a-cast.json', { version: 2, recordingId: id(4), relativeCastPath: 'notes.txt', recordingState: 'recording' }],
    ['folder.json', { name: 'beside a folder named folder.cast', recordingState: 'recording' }],
    ['link.json', { name: 'beside a symlink named link.cast', recordingState: 'recording' }],
    ['nul.json', { version: 2, recordingId: id(5), relativeCastPath: 'a\u0000b.cast', recordingState: 'recording' }],
    ['bad-id.json', { version: 2, recordingId: '../escape', relativeCastPath: 'x.cast', recordingState: 'recording' }],
    ['old-version.json', { version: 1, recordingId: id(6), relativeCastPath: 'y.cast', recordingState: 'recording' }],
  ]
  try {
    await mkdir(join(root, 'folder.cast'), { recursive: true })
    await writeFile(join(home, 'elsewhere.cast'), '')
    await symlink(join(home, 'elsewhere.cast'), join(root, 'link.cast'))
    for (const [name, value] of candidates) {
      const text = `${JSON.stringify(value, null, 2)}\n`
      files.set(join(root, name), text)
      await writeFile(join(root, name), text)
    }
    const { service } = createHarness(home, root)
    assert.deepEqual(await service.listRecordings(), [])
    for (const [filePath, text] of files) {
      assert.equal(await readFile(filePath, 'utf8'), text, `${filePath} was rewritten`)
    }
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Changing the recording root
test('persisting a new root retains historical roots that are temporarily unavailable', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-unavailable-root-'))
  const firstRoot = join(home, 'first')
  const unavailableRoot = join(home, 'first-unmounted')
  const secondRoot = join(home, 'second')
  try {
    const harness = createHarness(home, firstRoot)
    const first = harness.service.start('first')
    harness.service.appendOutput('first', 'historical')
    await stop(harness.service, 'first')
    const indexedFirstRoot = await realpath(firstRoot)
    await rename(firstRoot, unavailableRoot)

    harness.settings.recording.directory = secondRoot
    const whileUnavailable = new TerminalRecordingService(harness.options)
    const second = whileUnavailable.start('second')
    await stop(whileUnavailable, 'second')
    const index = JSON.parse(await readFile(harness.options.getLibraryIndexPath(), 'utf8'))
    assert.equal(index.roots.includes(indexedFirstRoot), true)
    assert.equal(index.roots.some((root) => root.endsWith('/second')), true)

    await rename(unavailableRoot, firstRoot)
    const afterRemount = new TerminalRecordingService(harness.options)
    const recordings = await afterRemount.listRecordings()
    assert.deepEqual(new Set(recordings.map((item) => item.recordingId)), new Set([first.recordingId, second.recordingId]))
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Recording deletion
// @covers recording: Storage safety and recovery
test('active recordings cannot be deleted by id and unknown ids do not authorize paths', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-delete-'))
  const root = join(home, 'recordings')
  try {
    const { service } = createHarness(home, root)
    const started = service.start('active')
    service.appendOutput('active', 'running')
    await assert.rejects(service.deleteRecordingById(started.recordingId), /stop the active/i)
    await assert.rejects(service.resolveRevealPathById('../outside'), /invalid/i)
    service.finalize('active')
    await service.deleteRecordingById(started.recordingId)
    await assert.rejects(service.resolveRevealPathById(started.recordingId), /does not exist/i)
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

test('metadata write failure reports a deterministic path-free failed state', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-fault-'))
  const root = join(home, 'recordings')
  try {
    const { options } = createHarness(home, root)
    options.writeMetadataAtomically = () => {
      throw new Error(`${root}/private-sidecar.json could not be written`)
    }
    const service = new TerminalRecordingService(options)
    const started = service.start('fault')
    assert.equal(started.status, 'failed')
    assert.equal(started.errorMessage, 'The recording could not be written.')
    assert.equal(service.getState('fault').status, 'failed')
    assert.equal(service.activeRecordings.size, 0)
    assertPathFree(started)
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Recording failure does not affect the PTY
test('a disk-full cast stream error removes the active writer and persists failed lifecycle metadata', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-stream-fault-'))
  const root = join(home, 'recordings')
  try {
    const { service } = createHarness(home, root)
    const started = service.start('stream-fault')
    const active = service.activeRecordings.get('stream-fault')
    assert.ok(active)
    await once(active.stream, 'ready')
    const files = await findRecordingFiles(root, started.recordingId)
    active.stream.emit('error', Object.assign(new Error(`${root}/private.cast failed`), { code: 'ENOSPC' }))
    assert.equal(service.activeRecordings.size, 0)
    assert.equal(service.getState('stream-fault').status, 'failed')
    assertPathFree(service.getState('stream-fault'))
    // The failed lifecycle is written before the error handler returns.
    const metadata = JSON.parse(await readFile(files.metadata, 'utf8'))
    assert.equal(metadata.recordingState, 'failed')
    assert.equal(metadata.endedAt !== null, true)
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

async function importBundled(relativePath) {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'terminay-recording-service-bundle-'))
  const outputPath = join(temporaryDirectory, `${relativePath.split('/').pop()}.mjs`)
  try {
    await build({
      bundle: true,
      entryPoints: [new URL(relativePath, import.meta.url).pathname],
      format: 'esm',
      outfile: outputPath,
      platform: 'node',
      target: 'node20',
    })
    return await import(outputPath)
  } finally {
    await rm(temporaryDirectory, { force: true, recursive: true })
  }
}


// @covers recording: Recording output preserves UTF-8 stream boundaries
test('byte output keeps UTF-8 decoder state only within the active desktop recording', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-desktop-recording-utf8-'));
  const root = join(home, 'casts'); const { service } = createHarness(home, root);
  const outputs = async recordingId => {
    const paths = await findRecordingFiles(root, recordingId);
    return (await readFile(paths.cast, 'utf8')).split('\n').filter(Boolean).slice(1).map(JSON.parse).filter(record => record[1] === 'o').map(record => record[2]).join('');
  };
  try {
    for (const character of ['€', '😀']) {
      const bytes = new TextEncoder().encode(character);
      for (let split = 1; split < bytes.length; split++) {
        const state = service.start('utf8');
        service.appendOutputBytes('utf8', bytes.subarray(0, split));
        service.appendOutputBytes('utf8', bytes.subarray(split));
        await stop(service, 'utf8', 0);
        assert.equal(await outputs(state.recordingId), character);
      }
    }
    const first = service.start('utf8');
    service.appendOutputBytes('utf8', Uint8Array.of(0xe2));
    await stop(service, 'utf8');
    assert.equal(await outputs(first.recordingId), '\ufffd');
    const second = service.start('utf8');
    service.appendOutputBytes('utf8', Uint8Array.of(0x82, 0xac));
    await stop(service, 'utf8');
    assert.equal(await outputs(second.recordingId), '\ufffd\ufffd');
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Finalization and interruption
test('quitting finalizes an active recording as interrupted and flushes its last chunk (#771)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-quit-'));
  const root = join(home, 'recordings');
  try {
    const { service } = createHarness(home, root);
    const started = service.start('quit-session');
    service.appendOutput('quit-session', 'the final chunk\n');
    // A partial UTF-8 character is held in the decoder, not the stream: only
    // finalizing flushes it, so this proves the quit path finalizes and flushes.
    service.appendOutputBytes('quit-session', Uint8Array.of(0xe2));

    // The desktop quit path, with the person keeping their terminals: no exit
    // event fires, so only the quit path itself can finalize the recording.
    await runDesktopShutdown({
      closeLast: async () => {},
      diagnostics: { record: async () => {}, close: async () => {} },
      endTerminals: false,
      mcpHost: null,
      recordings: service,
      remoteExposure: null,
      terminalAuthority: null,
    });

    const files = await findRecordingFiles(root, started.recordingId);
    const metadata = JSON.parse(await readFile(files.metadata, 'utf8'));
    assert.equal(metadata.recordingState, 'interrupted');
    assert.equal(metadata.endedAt !== null, true);
    const cast = await readFile(files.cast, 'utf8');
    assert.equal(cast.includes('the final chunk'), true, 'the last chunk reached disk');
    assert.equal(cast.includes('\ufffd'), true, 'the decoder tail reached disk');
    const [listed] = await service.listRecordings();
    assert.equal(listed.recordingState, 'interrupted');
  } finally {
    await rm(home, { force: true, recursive: true });
  }
});

// @covers recording: Finalization and interruption
test('one recording that will not finalize does not leave the others active (#771)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-quit-failure-'));
  const root = join(home, 'recordings');
  try {
    const { options } = createHarness(home, root);
    let failNext = false;
    options.onStateChanged = () => {
      if (failNext) {
        failNext = false;
        throw new Error('state observer failed');
      }
    };
    const service = new TerminalRecordingService(options);
    const first = service.start('first');
    const second = service.start('second');
    service.appendOutput('first', 'a');
    service.appendOutput('second', 'b');
    failNext = true;
    await assert.rejects(service.shutdown(), /state observer failed/);
    const listed = await service.listRecordings();
    assert.deepEqual(
      new Set(listed.map((item) => item.recordingId)),
      new Set([first.recordingId, second.recordingId]),
    );
    assert.equal(listed.every((item) => item.recordingState === 'interrupted'), true);
  } finally {
    await rm(home, { force: true, recursive: true });
  }
});

test('a terminal exit maps to its recording state (#771)', () => {
  assert.equal(recordingLifecycleForExitReason('exit'), 'completed');
  assert.equal(recordingLifecycleForExitReason('killed'), 'completed');
  assert.equal(recordingLifecycleForExitReason('shutdown'), 'interrupted');
  assert.equal(recordingLifecycleForExitReason('interrupted'), 'interrupted');
});

// @covers recording: Finalization and interruption
test('a terminal that exits cleanly during quit keeps its completed recording (#771)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-quit-completed-'));
  const root = join(home, 'recordings');
  try {
    const { service } = createHarness(home, root);
    const started = service.start('ended-session');
    service.appendOutput('ended-session', 'finished cleanly\n');
    const closed = once(service.activeRecordings.get('ended-session').stream, 'close');

    // Ending terminals delivers each exit before the quit path runs, mapped to
    // its recording state, so the recording is already completed when the quit
    // path finalizes the rest.
    await runDesktopShutdown({
      closeLast: async () => {},
      diagnostics: { record: async () => {}, close: async () => {} },
      endTerminals: true,
      mcpHost: null,
      recordings: service,
      remoteExposure: null,
      terminalAuthority: {
        endAllTerminalSessions: async () => {
          service.finalize('ended-session', 0, null, recordingLifecycleForExitReason('exit'));
          await closed;
        },
        shutdown: async () => {},
      },
    });

    const files = await findRecordingFiles(root, started.recordingId);
    const metadata = JSON.parse(await readFile(files.metadata, 'utf8'));
    assert.equal(metadata.recordingState, 'completed');
    assert.equal(metadata.exitCode, 0);
  } finally {
    await rm(home, { force: true, recursive: true });
  }
});

test('a terminal the quit ends is finalized interrupted (#771)', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-quit-ended-'));
  const root = join(home, 'recordings');
  try {
    const { service } = createHarness(home, root);
    const started = service.start('shutdown-session');
    service.appendOutput('shutdown-session', 'cut short\n');
    const closed = once(service.activeRecordings.get('shutdown-session').stream, 'close');

    await runDesktopShutdown({
      closeLast: async () => {},
      diagnostics: { record: async () => {}, close: async () => {} },
      endTerminals: true,
      mcpHost: null,
      recordings: service,
      remoteExposure: null,
      terminalAuthority: {
        endAllTerminalSessions: async () => {
          // The real quit kills the shell with exit 143 and reason 'shutdown'.
          service.finalize('shutdown-session', 143, 15, recordingLifecycleForExitReason('shutdown'));
          await closed;
        },
        shutdown: async () => {},
      },
    });

    const files = await findRecordingFiles(root, started.recordingId);
    const metadata = JSON.parse(await readFile(files.metadata, 'utf8'));
    assert.equal(metadata.recordingState, 'interrupted');
    assert.equal(metadata.exitCode, 143);
  } finally {
    await rm(home, { force: true, recursive: true });
  }
});

// @covers recording: A recorded event is written without a disk flush
test('a burst of recorded output does not rewrite the sidecar per chunk, and stop writes the final counts', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-burst-'))
  const root = join(home, 'recordings')
  const chunks = 200
  try {
    const { options } = createHarness(home, root)
    let sidecarWrites = 0
    options.writeMetadataAtomically = (file, value) => {
      sidecarWrites += 1
      writeFileSync(file, JSON.stringify(value))
    }
    const service = new TerminalRecordingService(options)
    const started = service.start('burst')
    const active = service.activeRecordings.get('burst')
    await once(active.stream, 'ready')
    const before = sidecarWrites
    for (let index = 0; index < chunks; index += 1) service.appendOutput('burst', `line ${index}\r\n`)
    const during = sidecarWrites - before
    console.log(`sidecar writes during ${chunks} output chunks: ${during}`)
    assert.ok(during <= 1, `expected at most one sidecar write for the burst, saw ${during} for ${chunks} chunks`)

    const listed = (await service.listRecordings()).find((item) => item.recordingId === started.recordingId)
    assert.equal(listed.eventCount, chunks)

    service.finalize('burst')
    await once(active.stream, 'close')
    const files = await findRecordingFiles(root, started.recordingId)
    const metadata = JSON.parse(await readFile(files.metadata, 'utf8'))
    assert.equal(metadata.recordingState, 'completed')
    assert.equal(metadata.eventCount, chunks)
    const events = (await readFile(files.cast, 'utf8')).trim().split('\n').slice(1)
    assert.equal(events.length, chunks)
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: A recorded event is written without a disk flush
test('Desktop: the sidecar catches up behind the ramp, the first input is written at once, and nothing is written after finalize', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-ramp-'))
  const root = join(home, 'recordings')
  try {
    const { options } = createHarness(home, root, { captureInput: true })
    let sidecarWrites = 0
    let last = null
    options.writeMetadataAtomically = (file, value) => {
      sidecarWrites += 1
      last = JSON.parse(JSON.stringify(value))
      writeFileSync(file, JSON.stringify(value))
    }
    const service = new TerminalRecordingService(options)
    service.start('ramp')
    const active = service.activeRecordings.get('ramp')
    await once(active.stream, 'ready')
    for (let index = 0; index < 50; index += 1) service.appendOutput('ramp', `line ${index}\r\n`)
    assert.ok(last.eventCount < 50, 'the sidecar trails a burst')
    service.appendInput('ramp', 'y')
    assert.equal(last.capturedInput, true, 'the first captured input is written at once')
    await new Promise((resolve) => setTimeout(resolve, 1_300))
    assert.equal(last.eventCount, 51, 'the collapsed write lands at the end of the interval')
    service.appendOutput('ramp', 'tail\r\n')
    service.appendOutput('ramp', 'tail\r\n')
    service.finalize('ramp')
    const final = sidecarWrites
    assert.equal(last.recordingState, 'completed')
    await new Promise((resolve) => setTimeout(resolve, 2_300))
    assert.equal(sidecarWrites, final, 'the ramp does not outlive the recording')
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})

// @covers recording: Storage safety and recovery
test('Desktop: restart recovery takes the event count, size and input flag from the cast', async () => {
  const home = await mkdtemp(join(tmpdir(), 'terminay-recording-recover-'))
  const root = join(home, 'recordings')
  try {
    const { options } = createHarness(home, root, { captureInput: true })
    const service = new TerminalRecordingService(options)
    const started = service.start('crash')
    const active = service.activeRecordings.get('crash')
    await once(active.stream, 'ready')
    service.appendOutput('crash', 'first\r\n')
    for (let index = 0; index < 100; index += 1) service.appendOutput('crash', `line ${index}\r\n`)
    service.appendResize('crash', 132, 40)
    service.appendInput('crash', 'y')
    service.appendOutput('crash', 'after\r\n')
    // Let the stream reach the file, then abandon the service as a crash would.
    await new Promise((resolve) => active.stream.write('', resolve))
    const files = await findRecordingFiles(root, started.recordingId)
    const before = JSON.parse(await readFile(files.metadata, 'utf8'))
    assert.ok(before.eventCount < 104, 'the sidecar trails the cast before the crash')

    const restarted = new TerminalRecordingService(options)
    const metadata = JSON.parse(await readFile(files.metadata, 'utf8'))
    assert.equal(metadata.recordingState, 'interrupted')
    assert.equal(metadata.eventCount, 104)
    assert.equal(metadata.capturedInput, true)
    assert.equal(metadata.cols, 132)
    assert.equal(metadata.rows, 40)
    assert.equal(metadata.bytesWritten, (await stat(files.cast)).size)
    void restarted
    active.stream.destroy()
  } finally {
    await rm(home, { force: true, recursive: true })
  }
})
