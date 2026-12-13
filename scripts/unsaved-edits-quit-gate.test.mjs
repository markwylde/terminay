import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const { createUnsavedEditsQuitGate, QUIT_GATE_WINDOW_TIMEOUT_MS } = await importGate()

/**
 * A window as Electron closes it: `close()` either closes at once, or asks the
 * person through `will-prevent-unload`, which the host reports to the gate.
 */
function fakeWindow(gate, behaviour = 'close') {
  const listeners = new Set()
  const window = {
    destroyed: false,
    closeCalls: 0,
    destroyCalls: 0,
    isDestroyed: () => window.destroyed,
    once: (event, listener) => { if (event === 'closed') listeners.add(listener) },
    removeListener: (event, listener) => { if (event === 'closed') listeners.delete(listener) },
    finishClosing: () => {
      window.destroyed = true
      for (const listener of [...listeners]) listener()
      listeners.clear()
    },
    destroy: () => {
      window.destroyCalls += 1
      window.finishClosing()
    },
    close: () => {
      window.closeCalls += 1
      if (behaviour === 'close') queueMicrotask(window.finishClosing)
      else if (behaviour === 'keep') queueMicrotask(() => {
        gate.recordUnloadQuestion(window)
        gate.recordUnloadAnswer(window, false)
      })
      else if (behaviour === 'discard') {
        queueMicrotask(() => {
          gate.recordUnloadQuestion(window)
          gate.recordUnloadAnswer(window, true)
          setTimeout(window.finishClosing, 5)
        })
      }
      // 'hang': the renderer never answers.
    },
  }
  return window
}

/** Timers the test fires by hand. */
function manualTimers() {
  const pending = new Map()
  let next = 1
  return {
    setTimeout: (callback, ms) => { const id = next++; pending.set(id, { callback, ms }); return id },
    clearTimeout: (id) => { pending.delete(id) },
    fireAll: () => { for (const [id, { callback }] of [...pending]) { pending.delete(id); callback() } },
    pending,
  }
}

// @covers settings-shortcuts-and-desktop-integration: Quitting resolves unsaved Settings edits before shutdown
test('every auxiliary window closes, so the quit may go on', async () => {
  const gate = createUnsavedEditsQuitGate()
  const windows = [fakeWindow(gate), fakeWindow(gate)]
  assert.equal(await gate.closeAll(windows), true)
  assert.deepEqual(windows.map((w) => w.closeCalls), [1, 1])
  assert.ok(windows.every((w) => w.isDestroyed()))
})

// @covers settings-shortcuts-and-desktop-integration: Keep Editing cancels the quit
test('Keep Editing stops the quit and leaves later windows open (#1037)', async () => {
  const gate = createUnsavedEditsQuitGate()
  const settings = fakeWindow(gate, 'keep')
  const later = fakeWindow(gate)
  assert.equal(await gate.closeAll([settings, later]), false)
  assert.equal(settings.isDestroyed(), false)
  assert.equal(later.closeCalls, 0, 'a window after the one kept open is not closed')
})

test('Discard Changes waits for Settings to close, then goes on', async () => {
  const gate = createUnsavedEditsQuitGate()
  const settings = fakeWindow(gate, 'discard')
  assert.equal(await gate.closeAll([settings]), true)
  assert.equal(settings.destroyCalls, 0)
})

test('a window already closed is skipped', async () => {
  const gate = createUnsavedEditsQuitGate()
  const gone = fakeWindow(gate)
  gone.destroyed = true
  assert.equal(await gate.closeAll([gone]), true)
  assert.equal(gone.closeCalls, 0)
})

// @covers settings-shortcuts-and-desktop-integration: An unanswering auxiliary window cannot hold a quit
test('a window that never answers is destroyed at the bound, so it cannot keep Terminay open', async () => {
  assert.equal(QUIT_GATE_WINDOW_TIMEOUT_MS, 5_000)
  const timers = manualTimers()
  const gate = createUnsavedEditsQuitGate({ timers })
  const hung = fakeWindow(gate, 'hang')
  const result = gate.closeAll([hung])
  await Promise.resolve()
  assert.deepEqual([...timers.pending.values()].map((t) => t.ms), [5_000])
  timers.fireAll()
  assert.equal(await result, true)
  assert.equal(hung.destroyCalls, 1)
})

// @covers settings-shortcuts-and-desktop-integration: An unanswering auxiliary window cannot hold a quit
test('time spent answering never counts toward the bound', async () => {
  const timers = manualTimers()
  const gate = createUnsavedEditsQuitGate({ timers })
  const settings = fakeWindow(gate, 'hang')
  const result = gate.closeAll([settings])
  gate.recordUnloadQuestion(settings)
  assert.equal(timers.pending.size, 0, 'no bound runs while the question is open')
  gate.recordUnloadAnswer(settings, false)
  assert.equal(await result, false)
  assert.equal(settings.destroyCalls, 0)
})

test('a window still closing 5 s after Discard Changes is destroyed', async () => {
  const timers = manualTimers()
  const gate = createUnsavedEditsQuitGate({ timers })
  const settings = fakeWindow(gate, 'hang')
  const result = gate.closeAll([settings])
  gate.recordUnloadQuestion(settings)
  gate.recordUnloadAnswer(settings, true)
  assert.deepEqual([...timers.pending.values()].map((t) => t.ms), [5_000])
  timers.fireAll()
  assert.equal(await result, true)
  assert.equal(settings.destroyCalls, 1)
})

test('a window that closes in time leaves no bound behind', async () => {
  const timers = manualTimers()
  const gate = createUnsavedEditsQuitGate({ timers })
  assert.equal(await gate.closeAll([fakeWindow(gate)]), true)
  assert.equal(timers.pending.size, 0)
})

test('with no auxiliary windows the quit goes straight on', async () => {
  assert.equal(await createUnsavedEditsQuitGate().closeAll([]), true)
})

// @covers settings-shortcuts-and-desktop-integration: Keep Editing cancels the quit
test('a second pass after Keep Editing asks the same window again and can finish', async () => {
  const gate = createUnsavedEditsQuitGate()
  let answer = false
  const settings = fakeWindow(gate, 'hang')
  settings.close = () => {
    settings.closeCalls += 1
    queueMicrotask(() => {
      gate.recordUnloadQuestion(settings)
      gate.recordUnloadAnswer(settings, answer)
      if (answer) queueMicrotask(settings.finishClosing)
    })
  }
  assert.equal(await gate.closeAll([settings]), false)
  answer = true
  assert.equal(await gate.closeAll([settings]), true)
  assert.equal(settings.closeCalls, 2)
  assert.equal(settings.destroyCalls, 0)
})

test('a question already open when the quit arrives decides it, however long it takes', async () => {
  const timers = manualTimers()
  const gate = createUnsavedEditsQuitGate({ timers })
  const settings = fakeWindow(gate, 'hang')
  // Settings asks after Cmd+W, then the person quits while the question is open.
  gate.recordUnloadQuestion(settings)
  const result = gate.closeAll([settings])
  assert.equal(settings.closeCalls, 0, 'the quit does not ask a second time')
  assert.equal(timers.pending.size, 0, 'no bound runs while the question is open')
  gate.recordUnloadAnswer(settings, false)
  assert.equal(await result, false)
  assert.equal(settings.destroyCalls, 0)
})

test('Discard Changes on an earlier question for a reload still closes the window', async () => {
  const timers = manualTimers()
  const gate = createUnsavedEditsQuitGate({ timers })
  const settings = fakeWindow(gate)
  gate.recordUnloadQuestion(settings)
  const result = gate.closeAll([settings])
  // The reload goes ahead and the window stays open, so the quit closes it.
  gate.recordUnloadAnswer(settings, true)
  assert.equal(settings.closeCalls, 1)
  assert.equal(await result, true)
  assert.equal(settings.destroyCalls, 0)
})

test('a close that throws leaves nothing behind to destroy the window later', async () => {
  const timers = manualTimers()
  const gate = createUnsavedEditsQuitGate({ timers })
  const broken = fakeWindow(gate)
  broken.close = () => { throw new Error('close failed') }
  await assert.rejects(gate.closeAll([broken]), /close failed/u)
  assert.equal(timers.pending.size, 0)
  timers.fireAll()
  assert.equal(broken.destroyCalls, 0)
})

test('an answer for a window the gate is not closing is ignored', async () => {
  const timers = manualTimers()
  const gate = createUnsavedEditsQuitGate({ timers })
  const closing = fakeWindow(gate, 'hang')
  const other = fakeWindow(gate)
  const result = gate.closeAll([closing])
  gate.recordUnloadQuestion(other)
  gate.recordUnloadAnswer(other, false)
  assert.equal(timers.pending.size, 1, 'the bound for the window being closed still runs')
  closing.finishClosing()
  assert.equal(await result, true)
})

test('an answer given outside a quit changes nothing', async () => {
  const gate = createUnsavedEditsQuitGate()
  const settings = fakeWindow(gate)
  gate.recordUnloadAnswer(settings, false)
  assert.equal(await gate.closeAll([settings]), true)
})

async function importGate() {
  const dir = await mkdtemp(join(tmpdir(), 'unsaved-edits-quit-gate-'))
  const outfile = join(dir, 'unsavedEditsQuitGate.mjs')
  try {
    await build({
      entryPoints: [new URL('../electron/unsavedEditsQuitGate.ts', import.meta.url).pathname],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile,
      logLevel: 'silent',
    })
    return await import(outfile)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
