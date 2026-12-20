import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const bundleDirectory = await mkdtemp(path.join(os.tmpdir(), 'terminay-language-gateway-test-'))
const outputPath = path.join(bundleDirectory, 'language-gateway.cjs')

await build({
  bundle: true,
  entryPoints: ['src/services/fileViewer/languageGateway.ts'],
  format: 'cjs',
  logLevel: 'silent',
  outfile: outputPath,
  platform: 'node',
})

const {
  createLanguageGateway,
  DEFAULT_LANGUAGE_GATEWAY_TIMINGS,
  LANGUAGE_COMPLETION_DEBOUNCE_MS,
  LANGUAGE_COMPLETION_DEADLINE_MS,
  LANGUAGE_DEFINITION_DEADLINE_MS,
  LANGUAGE_HOVER_DEBOUNCE_MS,
  LANGUAGE_HOVER_DEADLINE_MS,
} = require(outputPath)

test.after(async () => {
  await rm(bundleDirectory, { force: true, recursive: true })
})

const FAST_TIMINGS = {
  debounceMs: { completion: 20, definition: 0, hover: 20 },
  deadlineMs: { completion: 1500, definition: 3000, hover: 1500 },
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((resolveFn, rejectFn) => {
    resolve = resolveFn
    reject = rejectFn
  })
  return { promise, reject, resolve }
}

/** Records every envelope the gateway sends and lets a test settle queries by
 * hand, which is how superseded and stale results are exercised. Each query
 * and each diagnostics unsubscribe also settles a promise, so a test waits on
 * the gateway reaching the transport rather than on its debounce timer. */
function createFakeTransport() {
  const queries = []
  const commands = []
  const diagnosticsListeners = []
  const queryWaiters = []
  const unsubscribed = deferred()
  let respond = () => ({ items: [], isIncomplete: false, isTruncated: false })
  return {
    commands,
    diagnosticsListeners,
    queries,
    unsubscribed: unsubscribed.promise,
    /** Resolves with the query record once `count` queries have arrived. */
    queryArrived(count = queries.length + 1) {
      if (queries.length >= count) return Promise.resolve(queries[count - 1])
      const waiter = deferred()
      queryWaiters.push({ count, resolve: waiter.resolve })
      return waiter.promise
    },
    setResponder(next) {
      respond = next
    },
    emitDiagnostics(payload) {
      for (const listener of diagnosticsListeners) listener(payload)
    },
    async query(operation, payload, options = {}) {
      const record = { operation, options, payload, signal: options.signal }
      queries.push(record)
      for (const waiter of queryWaiters.filter((entry) => entry.count <= queries.length)) {
        queryWaiters.splice(queryWaiters.indexOf(waiter), 1)
        waiter.resolve(queries[waiter.count - 1])
      }
      return respond(record)
    },
    async command(operation, payload) {
      commands.push({ operation, payload })
      return null
    },
    async subscribeEvents(_event, listener) {
      diagnosticsListeners.push(listener)
      return () => {
        const index = diagnosticsListeners.indexOf(listener)
        if (index >= 0) diagnosticsListeners.splice(index, 1)
        unsubscribed.resolve()
      }
    },
  }
}

function completionResult(revision, labels) {
  return {
    isIncomplete: false,
    isTruncated: false,
    items: labels.map((label) => ({ label })),
    path: 'src/index.ts',
    projectId: 'project-1',
    revision,
  }
}

test('language gateway ships the phase-4 debounce and deadline budget', () => {
  assert.equal(LANGUAGE_COMPLETION_DEBOUNCE_MS, 80)
  assert.equal(LANGUAGE_HOVER_DEBOUNCE_MS, 150)
  assert.equal(LANGUAGE_COMPLETION_DEADLINE_MS, 1500)
  assert.equal(LANGUAGE_HOVER_DEADLINE_MS, 1500)
  assert.equal(LANGUAGE_DEFINITION_DEADLINE_MS, 3000)
  assert.equal(DEFAULT_LANGUAGE_GATEWAY_TIMINGS.debounceMs.completion, 80)
  assert.equal(DEFAULT_LANGUAGE_GATEWAY_TIMINGS.deadlineMs.definition, 3000)
})

test('opening, changing, and closing a document counts revisions', async () => {
  const transport = createFakeTransport()
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })

  assert.equal(gateway.revision('project-1', 'src/index.ts'), 0)
  assert.equal(await gateway.open('project-1', 'src/index.ts', 'typescript', 'const a = 1\n'), true)
  assert.equal(gateway.revision('project-1', 'src/index.ts'), 1)
  await gateway.change('project-1', 'src/index.ts', 'const a = 2\n')
  await gateway.change('project-1', 'src/index.ts', 'const a = 3\n')
  assert.equal(gateway.revision('project-1', 'src/index.ts'), 3)
  await gateway.close('project-1', 'src/index.ts')

  assert.deepEqual(
    transport.commands.map((entry) => [entry.operation, entry.payload.revision]),
    [
      ['language.document.open', 1],
      ['language.document.change', 2],
      ['language.document.change', 3],
      ['language.document.close', 3],
    ],
  )
  assert.equal(transport.commands[0].payload.languageId, 'typescript')
  // A closed document starts counting again rather than inheriting a revision.
  assert.equal(gateway.revision('project-1', 'src/index.ts'), 0)
  gateway.dispose()
})

test('a burst of completions debounces into one query at the current revision', async () => {
  const transport = createFakeTransport()
  transport.setResponder((record) => completionResult(record.payload.revision, ['toUpperCase']))
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  await gateway.open('project-1', 'src/index.ts', 'typescript', 'util.\n')

  const first = gateway.completion('project-1', 'src/index.ts', { character: 5, line: 0 })
  const second = gateway.completion('project-1', 'src/index.ts', { character: 5, line: 0 })
  const third = gateway.completion('project-1', 'src/index.ts', { character: 5, line: 0 })

  assert.equal(await first, null)
  assert.equal(await second, null)
  const result = await third
  assert.deepEqual(result.items.map((item) => item.label), ['toUpperCase'])
  assert.equal(transport.queries.length, 1)
  assert.equal(transport.queries[0].operation, 'language.completion')
  assert.equal(transport.queries[0].payload.revision, 1)
  assert.equal(transport.queries[0].options.deadlineMs, 1500)
  gateway.dispose()
})

// @covers language-intelligence: Diagnostics are pushed and other features are pulled
test('a superseded in-flight query is aborted and its result is not delivered', async () => {
  const transport = createFakeTransport()
  const first = deferred()
  let queryIndex = 0
  transport.setResponder((record) => {
    queryIndex += 1
    return queryIndex === 1 ? first.promise : completionResult(record.payload.revision, ['second'])
  })
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  await gateway.open('project-1', 'src/index.ts', 'typescript', 'util.\n')

  const superseded = gateway.completion('project-1', 'src/index.ts', { character: 5, line: 0 })
  await transport.queryArrived(1)
  assert.equal(transport.queries.length, 1)
  assert.equal(transport.queries[0].signal.aborted, false)

  const winner = gateway.completion('project-1', 'src/index.ts', { character: 5, line: 0 })
  assert.equal(transport.queries[0].signal.aborted, true)
  assert.equal(await superseded, null)

  first.resolve(completionResult(1, ['first']))
  const result = await winner
  assert.deepEqual(result.items.map((item) => item.label), ['second'])
  gateway.dispose()
})

// @covers language-intelligence: Document text comes from the editor, project state from disk
test('a result computed against an older revision is dropped', async () => {
  const transport = createFakeTransport()
  const pending = deferred()
  transport.setResponder(() => pending.promise)
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  await gateway.open('project-1', 'src/index.ts', 'typescript', 'util.\n')

  const inFlight = gateway.hover('project-1', 'src/index.ts', { character: 1, line: 0 })
  await transport.queryArrived(1)
  assert.equal(transport.queries[0].payload.revision, 1)

  await gateway.change('project-1', 'src/index.ts', 'util.t\n')
  pending.resolve({
    contents: 'stale hover',
    isTruncated: false,
    path: 'src/index.ts',
    projectId: 'project-1',
    revision: 1,
  })
  assert.equal(await inFlight, null)
  gateway.dispose()
})

// @covers file-viewer: Text mode consumes server language features
test('diagnostics are filtered to the subscribed project and path', async () => {
  const transport = createFakeTransport()
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  const seen = []
  const stop = gateway.subscribeDiagnostics(
    { path: 'src/index.ts', projectId: 'project-1' },
    (event) => seen.push(event),
  )

  const diagnostic = {
    message: 'Type error',
    range: { end: { character: 3, line: 0 }, start: { character: 0, line: 0 } },
    severity: 'error',
  }
  transport.emitDiagnostics({
    diagnostics: [diagnostic],
    isTruncated: false,
    path: 'src/other.ts',
    projectId: 'project-1',
    revision: 1,
  })
  transport.emitDiagnostics({
    diagnostics: [diagnostic],
    isTruncated: false,
    path: 'src/index.ts',
    projectId: 'project-2',
    revision: 1,
  })
  transport.emitDiagnostics({
    diagnostics: [diagnostic],
    isTruncated: false,
    path: 'src/index.ts',
    projectId: 'project-1',
    revision: 2,
  })

  assert.equal(seen.length, 1)
  assert.equal(seen[0].revision, 2)
  assert.equal(seen[0].diagnostics[0].message, 'Type error')
  // The event stream is released either by stop() itself or, if stop() came
  // before the subscription settled, as soon as it does.
  stop()
  await transport.unsubscribed
  assert.equal(transport.diagnosticsListeners.length, 0)
  gateway.dispose()
})

test('a document opens only once the diagnostics stream is live, so its first diagnostics are seen', async () => {
  const transport = createFakeTransport()
  // The stream takes a while to open; the server publishes the moment the
  // document is opened, and not again until it changes.
  const streamOpen = deferred()
  const subscribe = transport.subscribeEvents
  transport.subscribeEvents = async (event, listener) => {
    await streamOpen.promise
    return subscribe(event, listener)
  }
  const command = transport.command
  transport.command = async (operation, payload) => {
    const result = await command(operation, payload)
    if (/open/iu.test(operation))
      transport.emitDiagnostics({
        diagnostics: [{ message: 'first', range: { end: { character: 1, line: 0 }, start: { character: 0, line: 0 } }, severity: 'error' }],
        isTruncated: false,
        path: 'src/index.ts',
        projectId: 'project-1',
        revision: payload.revision,
      })
    return result
  }
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  const seen = []
  gateway.subscribeDiagnostics({ path: 'src/index.ts', projectId: 'project-1' }, (event) => seen.push(event))
  const opening = gateway.open('project-1', 'src/index.ts', 'typescript', 'const a: number = "x"')
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(transport.commands.length, 0, 'nothing is opened before the stream is live')
  streamOpen.resolve()
  assert.equal(await opening, true)
  assert.deepEqual(seen.map((event) => event.diagnostics[0].message), ['first'])
  gateway.dispose()
})

// @covers language-intelligence: Session failure degrades quietly
test('a failed request leaves the editor with no error to surface', async () => {
  const transport = createFakeTransport()
  transport.setResponder(() => {
    throw new Error('language session unavailable')
  })
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  assert.equal(await gateway.capabilities('project-1', 'src/index.ts'), null)
  assert.equal(await gateway.definition('project-1', 'src/index.ts', { character: 0, line: 0 }), null)
  gateway.dispose()
})

// @covers language-intelligence: Large document text travels in the command body
test('changes made while one is in flight coalesce into one send of the newest text', async () => {
  const transport = createFakeTransport()
  const gate = deferred()
  const baseCommand = transport.command
  transport.command = async (operation, payload) => {
    const result = await baseCommand(operation, payload)
    if (operation === 'language.document.change' && payload.revision === 2) await gate.promise
    return result
  }
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  await gateway.open('project-1', 'src/index.ts', 'typescript', 'v1')
  const first = gateway.change('project-1', 'src/index.ts', 'v2')
  const second = gateway.change('project-1', 'src/index.ts', 'v3')
  const third = gateway.change('project-1', 'src/index.ts', 'v4')
  assert.equal(gateway.revision('project-1', 'src/index.ts'), 4)
  gate.resolve()
  await Promise.all([first, second, third])
  assert.deepEqual(
    transport.commands.filter((entry) => entry.operation === 'language.document.change').map((entry) => [entry.payload.revision, entry.payload.text]),
    [
      [2, 'v2'],
      [4, 'v4'],
    ],
  )
  gateway.dispose()
})

test('a change made just as the change loop finishes is still sent', async () => {
  // Fire the next edit at every microtask depth around the loop's exit, so
  // it lands in any gap between the loop ending and the gateway noticing.
  for (let depth = 0; depth < 8; depth += 1) {
    const transport = createFakeTransport()
    const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
    await gateway.open('project-1', 'src/index.ts', 'typescript', 'v1')
    let later
    const baseCommand = transport.command
    transport.command = async (operation, payload) => {
      const result = await baseCommand(operation, payload)
      if (operation === 'language.document.change' && payload.text === 'v2') {
        later = (async () => {
          for (let tick = 0; tick < depth; tick += 1) await Promise.resolve()
          await gateway.change('project-1', 'src/index.ts', 'v3')
        })()
      }
      return result
    }
    await gateway.change('project-1', 'src/index.ts', 'v2')
    await later
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve()
    assert.deepEqual(
      transport.commands.filter((entry) => entry.operation === 'language.document.change').map((entry) => entry.payload.text),
      ['v2', 'v3'],
      `edit at microtask depth ${depth} was dropped`,
    )
    gateway.dispose()
  }
})

// @covers language-intelligence: Large document text travels in the command body
test('re-opening a document drops an older queued change', async () => {
  const transport = createFakeTransport()
  const gate = deferred()
  const baseCommand = transport.command
  transport.command = async (operation, payload) => {
    const result = await baseCommand(operation, payload)
    if (operation === 'language.document.change' && payload.revision === 2) await gate.promise
    return result
  }
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  await gateway.open('project-1', 'src/index.ts', 'typescript', 'v1')
  const inFlight = gateway.change('project-1', 'src/index.ts', 'v2')
  void gateway.change('project-1', 'src/index.ts', 'stale')
  await gateway.open('project-1', 'src/index.ts', 'typescript', 'fresh')
  gate.resolve()
  await inFlight
  assert.deepEqual(
    transport.commands.map((entry) => [entry.operation, entry.payload.text]).filter(([, text]) => text !== undefined),
    [
      ['language.document.open', 'v1'],
      ['language.document.change', 'v2'],
      ['language.document.open', 'fresh'],
    ],
  )
  gateway.dispose()
})

test('a stale opener closing a document leaves it open for the panel that still shows it', async () => {
  // An editor that re-attaches while the language session is starting has two
  // opens in flight. The first attachment, already disposed, closes once its
  // open lands; the second must keep the document open and its edits flowing,
  // or the server drops the file and its diagnostics never arrive.
  const transport = createFakeTransport()
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  const [staleOpened, liveOpened] = await Promise.all([
    gateway.open('project-1', 'src/index.ts', 'typescript', 'v1'),
    gateway.open('project-1', 'src/index.ts', 'typescript', 'v1'),
  ])
  assert.equal(staleOpened, true)
  assert.equal(liveOpened, true)
  await gateway.close('project-1', 'src/index.ts')
  await gateway.change('project-1', 'src/index.ts', 'v2')

  assert.deepEqual(
    transport.commands.map((entry) => entry.operation),
    ['language.document.open', 'language.document.open', 'language.document.change'],
  )
  assert.equal(gateway.revision('project-1', 'src/index.ts'), 3)

  // The last holder letting go closes it for real.
  await gateway.close('project-1', 'src/index.ts')
  assert.equal(transport.commands.at(-1).operation, 'language.document.close')
  assert.equal(gateway.revision('project-1', 'src/index.ts'), 0)
  gateway.dispose()
})

test('a stale opener closing while the live open is still in flight leaves the document open', async () => {
  // Main CI 34363: both opens wait on a starting session. The stale
  // attachment's open lands first and it closes at once, while the live
  // attachment's open is still on its way. That close must not close the
  // document on the server, or the live editor never gets diagnostics.
  const transport = createFakeTransport()
  const opens = []
  const command = transport.command
  transport.command = async (operation, payload) => {
    if (operation !== 'language.document.open') return command(operation, payload)
    const landed = deferred()
    opens.push(landed)
    await landed.promise
    return command(operation, payload)
  }
  const gateway = createLanguageGateway({ timings: FAST_TIMINGS, transport })
  const staleOpen = gateway.open('project-1', 'src/index.ts', 'typescript', 'v1')
  const liveOpen = gateway.open('project-1', 'src/index.ts', 'typescript', 'v1')
  while (opens.length < 2) await new Promise((resolve) => setImmediate(resolve))

  opens[0].resolve()
  assert.equal(await staleOpen, true)
  await gateway.close('project-1', 'src/index.ts')
  opens[1].resolve()
  assert.equal(await liveOpen, true)
  await gateway.change('project-1', 'src/index.ts', 'v2')

  assert.deepEqual(
    transport.commands.map((entry) => entry.operation),
    ['language.document.open', 'language.document.open', 'language.document.change'],
  )

  await gateway.close('project-1', 'src/index.ts')
  assert.equal(transport.commands.at(-1).operation, 'language.document.close')
  gateway.dispose()
})
