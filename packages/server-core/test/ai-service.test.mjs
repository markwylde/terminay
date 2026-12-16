import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AiMetadataService,
  AiService,
  createDictationCredentials,
  TerminalService,
  terminalServiceReplaySource,
  AiServiceError,
  DictationService,
  ExactTerminalTargetRegistry,
  ServerVaultService,
  VaultProviderCredentialResolver,
  TerminalReplayRegistry,
} from '../dist/index.js'

const serverId = 'server-a'
const target = {
  serverId,
  projectId: 'project-a',
  panelId: 'panel-a',
  sessionId: 'session-a',
}

function createTarget(options = {}) {
  const authority = new ExactTerminalTargetRegistry(serverId)
  authority.register(target, options)
  return authority
}

function createCredentialVault() {
  const secrets = new Map([
    ['ai.codex', new Uint8Array(Buffer.from('codex-secret-sentinel'))],
    ['dictation.openai', new Uint8Array(Buffer.from('dictation-secret-sentinel'))],
  ])
  const adapter = {
    backend: 'custom',
    status: () => 'unlocked',
    list: () => [...secrets.keys()].map((id) => ({ id, configured: true })),
    unlock: async () => {},
    lock: () => {},
    put: async () => { throw new Error('not used') },
    replace: async () => { throw new Error('not used') },
    test: async (id) => { if (!secrets.has(id)) throw new Error('missing secret') },
    remove: async (id) => secrets.delete(id),
    rotate: async () => {},
    withSecret: async (id, callback) => {
      const value = secrets.get(id)
      if (value === undefined) throw new Error('missing secret')
      return callback(new Uint8Array(value))
    },
  }
  return new ServerVaultService(adapter)
}

// @covers ai-tab-metadata: Bounded generation context
test('AI metadata uses exact server replay context and applies one revision', async () => {
  const authority = createTarget({ title: 'Terminal', note: '' })
  const replay = new TerminalReplayRegistry({ maxBytes: 64, maxChars: 64 })
  replay.append(target.sessionId, '\u001b[31msecret from target\u001b[0m\n')
  replay.append('session-other', 'other terminal must not be included')
  let providerContext
  const service = new AiMetadataService({
    serverId,
    authority,
    replay,
    providers: {
      codex: {
        generate: async (request) => {
          providerContext = request.context
          return '"Build Warnings"'
        },
      },
    },
  })

  const result = await service.generate({
    requestId: 'request-a',
    clientId: 'client-a',
    target,
    targetType: 'title',
    provider: 'codex',
    model: 'test-model',
  })

  assert.equal(result.text, 'Build Warnings')
  assert.equal(result.revision, 1)
  assert.match(providerContext.text, /secret from target/)
  assert.doesNotMatch(providerContext.text, /other terminal/)
  assert.equal(providerContext.text.includes('\u001b'), false)
  assert.equal(authority.getTarget(target).title, 'Build Warnings')
})

// @covers ai-tab-metadata: Revision-checked application
test('AI metadata rejects stale revision and exited target without mutation', async () => {
  const authority = createTarget({ title: 'Original' })
  const replay = new TerminalReplayRegistry()
  replay.append(target.sessionId, 'output')
  let release
  const service = new AiMetadataService({
    serverId,
    authority,
    replay,
    providers: {
      codex: {
        generate: () => new Promise((resolve) => {
          release = resolve
        }),
      },
    },
  })
  const pending = service.generate({
    requestId: 'request-stale',
    clientId: 'client-a',
    target,
    targetType: 'title',
    expectedRevision: 0,
    provider: 'codex',
    model: 'test-model',
  })
  await new Promise((resolve) => setImmediate(resolve))
  authority.updateMetadata(target, 'title', 'Manual edit', 0)
  release('Generated stale title')
  await assert.rejects(pending, (error) => error instanceof AiServiceError && error.code === 'revision_conflict')
  assert.equal(authority.getTarget(target).title, 'Manual edit')

  const exitPending = service.generate({
    requestId: 'request-exit',
    clientId: 'client-a',
    target,
    targetType: 'title',
    expectedRevision: 1,
    provider: 'codex',
    model: 'test-model',
  })
  await new Promise((resolve) => setImmediate(resolve))
  authority.markExited(target)
  release('Generated after exit')
  await assert.rejects(exitPending, (error) => error instanceof AiServiceError && error.code === 'target_exited')
})

// @covers ai-tab-metadata: Failure behaviour
test('AI cancellation aborts provider work and exposes no provider output', async () => {
  const authority = createTarget()
  const replay = new TerminalReplayRegistry()
  let providerSignal
  const logs = []
  const service = new AiMetadataService({
    serverId,
    authority,
    replay,
    logger: { status: (event) => logs.push(event) },
    providers: {
      codex: {
        generate: ({ signal }) => {
          providerSignal = signal
          return new Promise(() => {})
        },
      },
    },
  })
  const pending = service.generate({
    requestId: 'request-cancel',
    clientId: 'client-a',
    target,
    targetType: 'note',
    provider: 'codex',
    model: 'test-model',
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(service.cancel('request-cancel'), true)
  await assert.rejects(pending, (error) => error instanceof AiServiceError && error.code === 'provider_cancelled')
  assert.equal(providerSignal.aborted, true)
  assert.equal(JSON.stringify(service.snapshots()).includes('secret'), false)
  assert.equal(logs.some((event) => 'text' in event || 'output' in event), false)
})

// @covers ai-tab-metadata: Bounded generation context
test('AI matrix bounds context/output, times out providers, and fences authorization changes', async () => {
  const authority = createTarget({ title: '', note: '', authorizedClients: ['client-a'] })
  const replay = new TerminalReplayRegistry({ maxBytes: 128, maxChars: 128 })
  replay.append(target.sessionId, 'x'.repeat(100))
  let seenContext
  const bounded = new AiMetadataService({
    serverId,
    authority,
    replay,
    providers: {
      codex: {
        generate: async ({ context }) => {
          seenContext = context
          return 'bounded title'
        },
      },
    },
    limits: { maxContextBytes: 8, maxContextChars: 8, maxProviderOutputBytes: 32 },
  })
  await bounded.generate({ requestId: 'matrix-bounded', clientId: 'client-a', target, targetType: 'title', provider: 'codex', model: 'test-model' })
  assert.ok(seenContext.bytes <= 8)
  assert.ok(seenContext.text.length <= 8)
  assert.equal(seenContext.truncated, true)

  const oversized = new AiMetadataService({
    serverId,
    authority,
    replay,
    providers: { codex: { generate: () => 'x'.repeat(33) } },
    limits: { maxProviderOutputBytes: 32 },
  })
  await assert.rejects(
    oversized.generate({ requestId: 'matrix-output', clientId: 'client-a', target, targetType: 'note', provider: 'codex', model: 'test-model' }),
    (error) => error instanceof AiServiceError && error.code === 'provider_output_too_large',
  )

  const timeout = new AiMetadataService({
    serverId,
    authority,
    replay,
    providers: { codex: { generate: () => new Promise(() => {}) } },
    limits: { providerTimeoutMs: 5 },
  })
  await assert.rejects(
    timeout.generate({ requestId: 'matrix-timeout', clientId: 'client-a', target, targetType: 'title', provider: 'codex', model: 'test-model' }),
    (error) => error instanceof AiServiceError && error.code === 'provider_timeout',
  )

  let release
  const focusChanged = new AiMetadataService({
    serverId,
    authority,
    replay,
    providers: {
      codex: {
        generate: () => new Promise((resolve) => { release = resolve }),
      },
    },
  })
  const pending = focusChanged.generate({ requestId: 'matrix-focus', clientId: 'client-a', target, targetType: 'title', provider: 'codex', model: 'test-model' })
  await new Promise((resolve) => setImmediate(resolve))
  authority.setAuthorizedClients(target, ['client-b'])
  release('must not apply')
  await assert.rejects(pending, (error) => error instanceof AiServiceError && error.code === 'not_authorized')
  assert.equal(authority.getTarget(target).title, 'bounded title')
})

// @covers dictation: Server transcription responsibilities
test('dictation validates bounded audio and writes only to original live target', async () => {
  const inserted = []
  const authority = createTarget({
    writeInput: (input) => inserted.push(input),
  })
  let seen
  const service = new DictationService({
    serverId,
    authority,
    provider: {
      transcribe: async (request) => {
        seen = request
        return { text: 'ls -la' }
      },
    },
    limits: { maxAudioBytes: 4, allowedAudioMimeTypes: ['audio/webm'] },
  })

  const result = await service.transcribe({
    requestId: 'dictation-a',
    clientId: 'client-a',
    target,
    mimeType: 'audio/webm;codecs=opus',
    audio: new Uint8Array([1, 2, 3]),
    appendNewline: true,
  })
  assert.equal(result.text, 'ls -la')
  assert.deepEqual(inserted, ['ls -la\n'])
  assert.deepEqual([...seen.audio], [1, 2, 3])
  assert.equal('apiKey' in seen, false)

  await assert.rejects(
    service.transcribe({ requestId: 'dictation-type', clientId: 'client-a', target, mimeType: 'audio/ogg', audio: new Uint8Array([1]) }),
    (error) => error instanceof AiServiceError && error.code === 'audio_type_unsupported',
  )
  await assert.rejects(
    service.transcribe({ requestId: 'dictation-size', clientId: 'client-a', target, mimeType: 'audio/webm', audio: new Uint8Array([1, 2, 3, 4, 5]) }),
    (error) => error instanceof AiServiceError && error.code === 'audio_too_large',
  )
})

// @covers dictation: Immutable insertion target
test('dictation cancellation and target exit prevent insertion', async () => {
  const inserted = []
  const authority = createTarget({ writeInput: (input) => inserted.push(input) })
  let release
  const service = new DictationService({
    serverId,
    authority,
    provider: {
      transcribe: () => new Promise((resolve) => {
        release = resolve
      }),
    },
  })
  const pending = service.transcribe({ requestId: 'dictation-cancel', clientId: 'client-a', target, mimeType: 'audio/webm', audio: new Uint8Array([1]) })
  await new Promise((resolve) => setImmediate(resolve))
  service.cancel('dictation-cancel')
  release({ text: 'must not insert' })
  await assert.rejects(pending, (error) => error instanceof AiServiceError && error.code === 'provider_cancelled')
  assert.deepEqual(inserted, [])

  const exitPending = service.transcribe({ requestId: 'dictation-exit', clientId: 'client-a', target, mimeType: 'audio/webm', audio: new Uint8Array([1]) })
  await new Promise((resolve) => setImmediate(resolve))
  authority.markExited(target)
  release({ text: 'must not insert' })
  await assert.rejects(exitPending, (error) => error instanceof AiServiceError && error.code === 'target_exited')
  assert.deepEqual(inserted, [])
})

test('dictation upload timeout detaches a slow async source', async () => {
  const authority = createTarget()
  const service = new DictationService({
    serverId,
    authority,
    provider: { transcribe: () => ({ text: 'never reached' }) },
    limits: { maxAudioUploadMs: 5 },
  })
  const audio = {
    async *[Symbol.asyncIterator]() {
      await new Promise(() => {})
      yield new Uint8Array([1])
    },
  }
  await assert.rejects(
    service.transcribe({ requestId: 'dictation-timeout', clientId: 'client-a', target, mimeType: 'audio/webm', audio }),
    (error) => error instanceof AiServiceError && error.code === 'audio_timeout',
  )
})

test('AI and dictation resolve provider credentials only inside server callbacks', async () => {
  const vault = createCredentialVault()
  const credentials = new VaultProviderCredentialResolver({
    vault,
    bindings: [
      { provider: 'codex', secretId: 'ai.codex' },
      { provider: 'openai', secretId: 'dictation.openai' },
    ],
  })
  const authority = createTarget({ writeInput: () => {} })
  const replay = new TerminalReplayRegistry()
  replay.append(target.sessionId, 'safe context')
  const logs = []
  let metadataSecret = ''
  const metadata = new AiMetadataService({
    serverId,
    authority,
    replay,
    credentialResolver: credentials,
    logger: { status: (event) => logs.push(event) },
    providers: {
      codex: {
        generate: async ({ withCredential }) => {
          metadataSecret = await withCredential((secret) => Buffer.from(secret).toString())
          return 'Safe title'
        },
      },
    },
  })
  const metadataResult = await metadata.generate({
    requestId: 'credential-metadata',
    clientId: 'client-a',
    target,
    targetType: 'title',
    provider: 'codex',
    model: 'test-model',
  })
  assert.equal(metadataResult.text, 'Safe title')
  assert.equal(metadataSecret, 'codex-secret-sentinel')
  assert.equal(JSON.stringify(metadata.snapshots()).includes('codex-secret-sentinel'), false)

  let dictationSecret = ''
  const dictation = new DictationService({
    serverId,
    authority,
    credentialResolver: credentials,
    logger: { status: (event) => logs.push(event) },
    settings: { enabled: true, provider: 'openai', model: 'test-transcribe' },
    provider: {
      transcribe: async ({ withCredential }) => {
        dictationSecret = await withCredential((secret) => Buffer.from(secret).toString())
        return { text: 'safe transcript' }
      },
    },
  })
  const dictationResult = await dictation.transcribe({
    requestId: 'credential-dictation',
    clientId: 'client-a',
    target,
    mimeType: 'audio/webm',
    audio: new Uint8Array([1]),
  })
  assert.equal(dictationResult.text, 'safe transcript')
  assert.equal(dictationSecret, 'dictation-secret-sentinel')
  assert.equal(JSON.stringify(dictation.snapshots()).includes('dictation-secret-sentinel'), false)
  assert.equal(JSON.stringify(logs).includes('secret-sentinel'), false)
  await assert.rejects(
    credentials.withCredential('missing-provider', () => 'not reached'),
    (error) => error instanceof AiServiceError && error.code === 'provider_unavailable' && !String(error).includes('secret-sentinel'),
  )
})

// Issue #1054: the dictation resolver refuses every provider but its own, so
// metadata generation and model discovery must never be handed it.
// @covers ai-tab-metadata: Identical generation behaviour on every server
test('AiService keeps the dictation credential resolver away from metadata generation and model discovery', async () => {
  const vault = {
    status: () => ({ state: 'unlocked', entries: [{ id: 'dictation-openai-api-key' }] }),
    withSecret: async (id, callback) => {
      assert.equal(id, 'dictation-openai-api-key')
      return callback(new Uint8Array(Buffer.from('dictation-secret-sentinel')))
    },
    put: async () => {}, replace: async () => {}, remove: async () => {},
  }
  const dictationCredentials = createDictationCredentials(vault)
  await assert.rejects(
    dictationCredentials.withCredential('codex', () => 'not reached'),
    { code: 'invalid_request' },
  )
  const replay = new TerminalReplayRegistry()
  replay.append(target.sessionId, 'build finished')
  const seen = { generate: 'unset', listModels: 'unset' }
  let dictationSecret = ''
  const service = new AiService({
    serverId,
    authority: createTarget({ title: 'Terminal', note: '', writeInput: () => {} }),
    replay,
    dictationProvider: {
      transcribe: async ({ withCredential }) => {
        dictationSecret = await withCredential((secret) => Buffer.from(secret).toString())
        return { text: 'spoken' }
      },
    },
    dictationSettings: { enabled: true, provider: 'openai', model: 'test-transcribe' },
    dictationCredentialResolver: dictationCredentials,
    providers: {
      codex: {
        generate: async (request) => {
          seen.generate = request.withCredential
          return 'Build Finished'
        },
        listModels: async (request) => {
          seen.listModels = request.withCredential
          return [{ id: 'gpt-test', label: 'GPT Test' }]
        },
      },
    },
  })
  const result = await service.generate({
    requestId: 'request-1054',
    clientId: 'client-a',
    target,
    targetType: 'title',
    provider: 'codex',
    model: 'test-model',
  })
  assert.equal(result.text, 'Build Finished')
  assert.deepEqual(await service.listModels('codex'), [{ id: 'gpt-test', label: 'GPT Test' }])
  // No metadata resolver: the CLI runs with its own sign-in.
  assert.equal(seen.generate, undefined)
  assert.equal(seen.listModels, undefined)
  // Dictation still resolves its own credential.
  const transcript = await service.transcribe({
    requestId: 'dictation-1054',
    clientId: 'client-a',
    target,
    mimeType: 'audio/webm',
    audio: new Uint8Array([1]),
  })
  assert.equal(transcript.text, 'spoken')
  assert.equal(dictationSecret, 'dictation-secret-sentinel')
})

test('AiService hands a metadata credential resolver to metadata generation only', async () => {
  const replay = new TerminalReplayRegistry()
  replay.append(target.sessionId, 'context')
  const metadataResolver = {
    withCredential: async (provider, callback) => {
      assert.equal(provider, 'codex')
      return callback(new Uint8Array(Buffer.from('metadata-secret')))
    },
  }
  let metadataSecret = ''
  let dictationCallback = 'unset'
  const service = new AiService({
    serverId,
    authority: createTarget({ title: 'Terminal', note: '', writeInput: () => {} }),
    replay,
    metadataCredentialResolver: metadataResolver,
    dictationProvider: {
      transcribe: async ({ withCredential }) => {
        dictationCallback = withCredential
        return { text: 'spoken' }
      },
    },
    dictationSettings: { enabled: true, provider: 'openai', model: 'test-transcribe' },
    providers: {
      codex: {
        generate: async ({ withCredential }) => {
          metadataSecret = await withCredential((secret) => Buffer.from(secret).toString())
          return 'Titled'
        },
        listModels: async ({ withCredential }) => {
          assert.equal(await withCredential((secret) => Buffer.from(secret).toString()), 'metadata-secret')
          return [{ id: 'resolved-model' }]
        },
      },
    },
  })
  const discovered = await service.listModels('codex')
  assert.deepEqual(discovered, [{ id: 'resolved-model', label: 'resolved-model' }])
  await service.generate({
    requestId: 'request-metadata-resolver',
    clientId: 'client-a',
    target,
    targetType: 'title',
    provider: 'codex',
    model: 'test-model',
  })
  assert.equal(metadataSecret, 'metadata-secret')
  await service.transcribe({
    requestId: 'dictation-metadata-resolver',
    clientId: 'client-a',
    target,
    mimeType: 'audio/webm',
    audio: new Uint8Array([1]),
  })
  assert.equal(dictationCallback, undefined)
})

function fakePty() {
  const processes = []
  return {
    processes,
    spawn() {
      const dataListeners = new Set()
      const process = {
        pid: 9200 + processes.length,
        write() {}, resize() {}, kill() {},
        onData(listener) { dataListeners.add(listener); return () => dataListeners.delete(listener) },
        onExit() { return () => {} },
        emitData(text) { for (const listener of dataListeners) listener(new TextEncoder().encode(text)) },
        emitBytes(bytes) { for (const listener of dataListeners) listener(bytes) },
      }
      processes.push(process)
      return process
    },
  }
}

// @covers ai-tab-metadata: AI provider execution happens on the server machine
test('the terminal service replay source reads the exact session’s retained output, normalized and bounded', async (t) => {
  const pty = fakePty()
  const terminal = new TerminalService({ serverId, ptyFactory: pty })
  t.after(() => terminal.shutdown())
  await terminal.createSession({ projectId: 'project-a', sessionId: 'session-a', cols: 80, rows: 24 })
  await terminal.createSession({ projectId: 'project-a', sessionId: 'session-b', cols: 80, rows: 24 })
  await terminal.createSession({ projectId: 'project-a', sessionId: 'session-quiet', cols: 80, rows: 24 })
  pty.processes[0].emitData('\u001b[32mnpm test\u001b[0m\r\nall passed\r\n')
  pty.processes[1].emitData('other terminal output')
  const source = terminalServiceReplaySource(() => terminal)
  const limits = { maxBytes: 1024, maxChars: 1024 }
  const snapshot = await source.read(target, limits)
  assert.match(snapshot.text, /npm test/)
  assert.match(snapshot.text, /all passed/)
  assert.equal(snapshot.text.includes('\u001b'), false)
  assert.doesNotMatch(snapshot.text, /other terminal/)
  assert.equal(snapshot.truncated, false)
  const bounded = await source.read(target, { maxBytes: 8, maxChars: 8 })
  assert.ok(bounded.bytes <= 8)
  assert.equal(bounded.truncated, true)
  const empty = { text: '', bytes: 0, truncated: false }
  assert.deepEqual(await source.read({ ...target, sessionId: 'missing' }, limits), empty)
  assert.deepEqual(await source.read({ ...target, sessionId: 'session-quiet' }, limits), empty)
  // The terminal service checks the full identity again.
  assert.throws(
    () => source.read({ ...target, projectId: 'project-b' }, limits),
    (error) => error?.code !== undefined,
  )
})

test('a replay window that starts mid-sequence drops its partial first line', async (t) => {
  const pty = fakePty()
  const terminal = new TerminalService({ serverId, ptyFactory: pty })
  t.after(() => terminal.shutdown())
  await terminal.createSession({ projectId: 'project-a', sessionId: 'session-a', cols: 80, rows: 24 })
  // 32 bytes from the end starts inside the colour sequence.
  pty.processes[0].emitData('\u001b]0;window title\u0007\u001b[38;2;255;0;128mcolour\r\nlast line ok\r\n')
  const source = terminalServiceReplaySource(terminal, { sourceBytes: 32 })
  const snapshot = await source.read(target, { maxBytes: 1024, maxChars: 1024 })
  assert.equal(snapshot.text.trim(), 'last line ok')
  assert.equal(snapshot.truncated, true)
})

test('a replay window cut inside full-screen output with no line feed keeps its text', async (t) => {
  const pty = fakePty()
  const terminal = new TerminalService({ serverId, ptyFactory: pty })
  t.after(() => terminal.shutdown())
  await terminal.createSession({ projectId: 'project-a', sessionId: 'session-a', cols: 80, rows: 24 })
  // Cursor-addressed redraws: no line feed or carriage return anywhere.
  pty.processes[0].emitData('\u001b[1;1Hheader text\u001b[2;1Hbuild 42% done\u001b[3;1Hready')
  const source = terminalServiceReplaySource(terminal, { sourceBytes: 40 })
  const snapshot = await source.read(target, { maxBytes: 1024, maxChars: 1024 })
  assert.match(snapshot.text, /build 42% done/)
  assert.match(snapshot.text, /ready/)
  assert.doesNotMatch(snapshot.text, /\[\d/)
  assert.equal(snapshot.truncated, true)
})

test('a replay window with no safe start, invalid bytes, or a small replay ring stays honest', async (t) => {
  const pty = fakePty()
  const terminal = new TerminalService({ serverId, ptyFactory: pty, maxReplayBytes: 64 })
  t.after(() => terminal.shutdown())
  for (const sessionId of ['session-a', 'session-b', 'session-c', 'session-d'])
    await terminal.createSession({ projectId: 'project-a', sessionId, cols: 80, rows: 24 })
  const limits = { maxBytes: 1024, maxChars: 1024 }
  // One long plain line cut mid-line: the text is kept and marked truncated.
  for (let chunk = 0; chunk < 10; chunk += 1) pty.processes[0].emitData('x'.repeat(10))
  const plain = await terminalServiceReplaySource(terminal, { sourceBytes: 40 }).read(target, limits)
  assert.equal(plain.text, 'x'.repeat(40))
  assert.equal(plain.truncated, true)
  // The default source window is larger than this ring: the read stays within it.
  const ring = await terminalServiceReplaySource(terminal).read(target, limits)
  assert.ok(ring.text.length <= 64 && ring.text.length > 0)
  assert.equal(ring.truncated, true)
  // Invalid UTF-8 decodes larger than its bytes without cutting real text.
  pty.processes[1].emitBytes(new Uint8Array([0x73, 0x74, 0x61, 0x72, 0x74, 0x20, 0xff, 0xfe, 0x20, 0x65, 0x6e, 0x64]))
  const invalid = await terminalServiceReplaySource(terminal).read({ ...target, sessionId: 'session-b' }, limits)
  assert.match(invalid.text, /^start .*end$/)
  assert.equal(invalid.truncated, false)
  // Output whose retained bytes were all evicted gives empty, truncated context.
  pty.processes[3].emitData('y'.repeat(100))
  assert.deepEqual(
    await terminalServiceReplaySource(terminal).read({ ...target, sessionId: 'session-d' }, limits),
    { text: '', bytes: 0, truncated: true },
  )
  // A quiet session is still read by full identity.
  assert.throws(
    () => terminalServiceReplaySource(terminal).read({ ...target, sessionId: 'session-c', projectId: 'project-b' }, limits),
    (error) => error?.code !== undefined,
  )
})
