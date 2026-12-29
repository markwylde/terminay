import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const { createGracefulQuitHandler, GRACEFUL_QUIT_DEADLINE_MS, GracefulQuitDeadlineError } = await importGracefulQuit()

test('Electron before-quit delegates authority teardown through the graceful gate', async () => {
  const main = await readFile(new URL('../electron/main.ts', import.meta.url), 'utf8')
  assert.match(main, /const handleBeforeQuit = createGracefulQuitHandler\(/u)
  assert.match(main, /shutdown: \(\) =>\s*runDesktopShutdown\(\{/u)
  assert.match(main, /terminalAuthority: serverTerminalAuthority/u)
  const sequence = await readFile(new URL('../electron/desktopShutdown.ts', import.meta.url), 'utf8')
  assert.match(sequence, /await Promise\.allSettled\(\[[\s\S]*terminalAuthority\?\.shutdown\(\)/u)
  assert.match(main, /app\.on\('before-quit', \(event\) => \{[\s\S]*handleBeforeQuit\(event\)/u)
  assert.doesNotMatch(main, /void serverTerminalAuthority\?\.shutdown\(\)/u)
  // The handler's default deadline bounds the quit, and abandoning it still
  // forgets saved MCP capabilities when the person chose to end terminals.
  const quitHandler = main.slice(main.indexOf('const handleBeforeQuit = createGracefulQuitHandler('), main.indexOf("app.on('before-quit'"))
  assert.doesNotMatch(quitHandler, /deadlineMs:/u)
  assert.match(quitHandler, /error instanceof GracefulQuitDeadlineError/u)
  assert.match(quitHandler, /onDeadline: \(\) =>\s*abandonDesktopShutdown\(\{ endTerminals: endTerminalsOnQuit, mcpHost \}\)/u)
  assert.match(quitHandler, /appUpdater\.finishQuit\(\(\) => app\.quit\(\)\)/u)
  assert.match(main, /app\.on\('will-quit', \(\) => appUpdater\?\.notifyWillQuit\(\)\)/u)
  assert.match(main, /nativeMacUpdater: process\.platform === 'darwin' \? nativeAutoUpdater : undefined/u)
})

test('a quit closes auxiliary windows before it marks Desktop quitting or shuts down (#1037)', async () => {
  const main = await readFile(new URL('../electron/main.ts', import.meta.url), 'utf8')
  const beforeQuit = main.slice(main.indexOf("app.on('before-quit'"), main.indexOf("app.on('window-all-closed'"))
  const gate = beforeQuit.indexOf('closeAuxiliaryWindowsForQuit()')
  assert.ok(gate > 0, 'before-quit runs the unsaved-edits gate')
  assert.ok(gate < beforeQuit.indexOf('isQuitting = true'), 'Desktop is marked quitting only after the gate')
  assert.ok(gate < beforeQuit.indexOf('parakeetRuntime.stop()'), 'dictation stops only after the gate')
  assert.ok(gate < beforeQuit.indexOf('handleBeforeQuit(event)'), 'shutdown begins only after the gate')
  assert.equal(beforeQuit.match(/isQuitting = true/gu)?.length, 1, 'the running-terminals answer does not mark Desktop quitting')
  assert.match(beforeQuit, /if \(!closed\) \{[\s\S]*cancelAcceptedQuit\(\)/u)
  // A repeated quit while windows are closing waits for that same pass.
  assert.match(beforeQuit, /if \(unsavedEditsQuitState === 'closing'\) return;/u)
  // Windows opened while earlier ones closed are closed too.
  const closeAll = main.slice(main.indexOf('async function closeAuxiliaryWindowsForQuit'), main.indexOf('function cancelAcceptedQuit'))
  assert.match(closeAll, /for \(;;\)[\s\S]*auxiliaryWindows\.has\(window\)/u)
  const requestQuit = main.slice(main.indexOf('requestQuit: () => {'), main.indexOf('requestClose:'))
  assert.doesNotMatch(requestQuit, /isQuitting = true/u)
  const cancel = main.slice(main.indexOf('function cancelAcceptedQuit'), main.indexOf('function cancelAcceptedQuit') + 300)
  assert.match(cancel, /isQuitConfirmed = false/u)
  assert.match(cancel, /endTerminalsOnQuit = false/u)
  assert.match(cancel, /cancelRestartToUpdate\(\)/u)
  const unload = main.slice(main.indexOf("'will-prevent-unload'"), main.indexOf("'will-prevent-unload'") + 1000)
  assert.ok(unload.indexOf('recordUnloadQuestion(window)') < unload.indexOf('showMessageBoxSync'), 'the bound pauses before the question is shown')
  // The answer reaches the gate even if the question could not be shown.
  assert.match(unload, /\} finally \{[\s\S]*recordUnloadAnswer\(window, discard\)/u)
})

test('graceful shutdown is held for at most 15 seconds by default (#740)', () => {
  assert.equal(GRACEFUL_QUIT_DEADLINE_MS, 15_000)
})

// @covers settings-shortcuts-and-desktop-integration: Repeated quits during graceful shutdown
test('before-quit waits for cleanup, coalesces repeat events, then permits the final quit', async () => {
  let resolveShutdown
  const shutdown = new Promise((resolve) => { resolveShutdown = resolve })
  let cleanupCalls = 0
  const cleanup = signal()
  const quit = signal()
  let quitCalls = 0
  const handler = createGracefulQuitHandler({
    app: { quit: () => { quitCalls += 1; quit.fire() } },
    shutdown: async () => {
      cleanupCalls += 1
      cleanup.fire()
      await shutdown
    },
  })
  const first = createEvent()
  const duplicate = createEvent()

  handler(first.event)
  handler(duplicate.event)
  assert.equal(first.prevented(), 1)
  assert.equal(duplicate.prevented(), 1)
  assert.equal(cleanupCalls, 0)
  assert.equal(quitCalls, 0)

  await cleanup.fired
  assert.equal(cleanupCalls, 1)
  assert.equal(quitCalls, 0)
  resolveShutdown()
  await quit.fired
  assert.equal(quitCalls, 1)

  const finalQuit = createEvent()
  handler(finalQuit.event)
  assert.equal(finalQuit.prevented(), 0)
  assert.equal(cleanupCalls, 1)
})

test('before-quit logs cleanup failure but still completes the quit path', async () => {
  const errors = []
  const quit = signal()
  let quitCalls = 0
  const handler = createGracefulQuitHandler({
    app: { quit: () => { quitCalls += 1; quit.fire() } },
    shutdown: async () => { throw new Error('close failed') },
    onShutdownError: (error) => errors.push(error),
  })
  const event = createEvent()
  handler(event.event)
  await quit.fired
  assert.equal(quitCalls, 1)
  assert.equal(event.prevented(), 1)
  assert.equal(errors.length, 1)
  assert.match(errors[0].message, /close failed/u)
})

// @covers settings-shortcuts-and-desktop-integration: Graceful shutdown on quit has a deadline
test('before-quit quits at the deadline when a shutdown step never settles (#740)', async () => {
  const errors = []
  const quit = signal()
  let quitCalls = 0
  const handler = createGracefulQuitHandler({
    app: { quit: () => { quitCalls += 1; quit.fire() } },
    // A never-settling step: an MCP socket or holder RPC that never answers.
    shutdown: () => new Promise(() => {}),
    onShutdownError: (error) => errors.push(error),
    deadlineMs: 50,
  })
  const first = createEvent()
  handler(first.event)
  assert.equal(first.prevented(), 1)

  const outcome = await Promise.race([
    quit.fired.then(() => 'quit'),
    delay(2_000).then(() => 'still waiting'),
  ])
  assert.equal(outcome, 'quit', 'Cmd+Q must quit once the shutdown deadline passes')
  assert.equal(quitCalls, 1)
  assert.equal(errors.length, 1)
  assert.ok(errors[0] instanceof GracefulQuitDeadlineError)
  assert.match(errors[0].message, /did not finish within 50 ms/u)

  const later = createEvent()
  handler(later.event)
  assert.equal(later.prevented(), 0, 'a later quit must not be cancelled')
})

// @covers settings-shortcuts-and-desktop-integration: Repeated quits during graceful shutdown
test('a quit pressed after the deadline is not cancelled while a step still hangs (#740)', async () => {
  const handler = createGracefulQuitHandler({
    app: { quit: () => {} },
    shutdown: () => new Promise(() => {}),
    deadlineMs: 20,
  })
  handler(createEvent().event)
  await delay(200)
  const later = createEvent()
  handler(later.event)
  assert.equal(later.prevented(), 0, 'a quit after the deadline must not be cancelled')
})

// @covers settings-shortcuts-and-desktop-integration: Repeated quits during graceful shutdown
test('a shutdown that settles after the deadline does not quit a second time', async () => {
  let resolveShutdown
  const quit = signal()
  let quitCalls = 0
  const handler = createGracefulQuitHandler({
    app: { quit: () => { quitCalls += 1; quit.fire() } },
    shutdown: () => new Promise((resolve) => { resolveShutdown = resolve }),
    deadlineMs: 20,
  })
  handler(createEvent().event)
  const outcome = await Promise.race([
    quit.fired.then(() => 'quit'),
    delay(2_000).then(() => 'still waiting'),
  ])
  assert.equal(outcome, 'quit')
  resolveShutdown()
  await delay(20)
  assert.equal(quitCalls, 1)
})

// @covers settings-shortcuts-and-desktop-integration: Graceful shutdown on quit has a deadline
test('a shutdown that settles before the deadline quits at once and clears the timer', async () => {
  const quit = signal()
  let quitCalls = 0
  const pending = new Set()
  let nextHandle = 0
  let requestedMs
  const timers = {
    setTimeout: (_callback, ms) => { requestedMs = ms; nextHandle += 1; pending.add(nextHandle); return nextHandle },
    clearTimeout: (handle) => { pending.delete(handle) },
  }
  const handler = createGracefulQuitHandler({
    app: { quit: () => { quitCalls += 1; quit.fire() } },
    shutdown: async () => {},
    timers,
  })
  handler(createEvent().event)
  assert.equal(requestedMs, 15_000)
  assert.equal(pending.size, 1)
  await quit.fired
  assert.equal(quitCalls, 1)
  assert.equal(pending.size, 0, 'the deadline timer must be cleared once shutdown settles')
})

// @covers settings-shortcuts-and-desktop-integration: Saved MCP capabilities are forgotten at the shutdown deadline
test('the deadline hook runs before the final quit, and a throwing hook still quits', async () => {
  const order = []
  const errors = []
  const quit = signal()
  const handler = createGracefulQuitHandler({
    app: { quit: () => { order.push('quit'); quit.fire() } },
    shutdown: () => new Promise(() => {}),
    onDeadline: () => { order.push('abandon'); throw new Error('forget failed') },
    onShutdownError: (error) => errors.push(error.message),
    deadlineMs: 20,
  })
  handler(createEvent().event)
  await quit.fired
  assert.deepEqual(order, ['abandon', 'quit'])
  assert.equal(errors.length, 2)
  assert.match(errors[0], /did not finish within 20 ms/u)
  assert.equal(errors[1], 'forget failed')
})

test('the deadline hook does not run when shutdown settles in time', async () => {
  let abandoned = 0
  const quit = signal()
  const handler = createGracefulQuitHandler({
    app: { quit: () => quit.fire() },
    shutdown: async () => {},
    onDeadline: () => { abandoned += 1 },
    deadlineMs: 20,
  })
  handler(createEvent().event)
  await quit.fired
  await delay(60)
  assert.equal(abandoned, 0)
})

test('a step that fails after the deadline is still reported, without a second quit', async () => {
  let rejectShutdown
  const errors = []
  const quit = signal()
  let quitCalls = 0
  const handler = createGracefulQuitHandler({
    app: { quit: () => { quitCalls += 1; quit.fire() } },
    shutdown: () => new Promise((_resolve, reject) => { rejectShutdown = reject }),
    onShutdownError: (error) => errors.push(error.message),
    deadlineMs: 20,
  })
  handler(createEvent().event)
  await quit.fired
  rejectShutdown(new Error('holder RPC failed late'))
  await delay(20)
  assert.equal(quitCalls, 1)
  assert.deepEqual(errors.slice(1), ['holder RPC failed late'])
})

test('a final quit that throws at the deadline is reported, not thrown from the timer', async () => {
  const errors = []
  let quitCalls = 0
  const handler = createGracefulQuitHandler({
    app: { quit: () => { quitCalls += 1; throw new Error('update file missing') } },
    shutdown: () => new Promise(() => {}),
    onShutdownError: (error) => errors.push(error.message),
    deadlineMs: 20,
  })
  handler(createEvent().event)
  await delay(100)
  assert.equal(quitCalls, 1)
  assert.equal(errors.at(-1), 'update file missing')
  const later = createEvent()
  handler(later.event)
  assert.equal(later.prevented(), 0)
})

function delay(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms).unref?.() })
}

function createEvent() {
  let preventions = 0
  return {
    event: { preventDefault: () => { preventions += 1 } },
    prevented: () => preventions,
  }
}

/** A promise a fake settles when it is called. */
function signal() {
  let fire
  const fired = new Promise((resolve) => { fire = resolve })
  return { fire: () => fire(), fired }
}

async function importGracefulQuit() {
  const directory = await mkdtemp(join(tmpdir(), 'terminay-graceful-quit-'))
  const outputPath = join(directory, 'graceful-quit.mjs')
  try {
    await build({
      bundle: true,
      format: 'esm',
      outfile: outputPath,
      platform: 'node',
      stdin: {
        contents: `export { createGracefulQuitHandler, GRACEFUL_QUIT_DEADLINE_MS, GracefulQuitDeadlineError } from ${JSON.stringify(new URL('../electron/gracefulQuit.ts', import.meta.url).pathname)}`,
        loader: 'ts',
        resolveDir: process.cwd(),
      },
      target: 'node24',
    })
    return await import(outputPath)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
