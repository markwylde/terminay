import assert from 'node:assert/strict'
import test from 'node:test'
import { createUnloadGrace, UNLOAD_GRACE_MS, UNLOAD_GRACE_RETRY_MS } from '../electron/unloadGrace.ts'
import { createUnsavedEditsQuitGate } from '../electron/unsavedEditsQuitGate.ts'

/** A clock the test moves. */
function clock() {
  let time = 0
  let next = 1
  const pending = new Map()
  return {
    pending,
    now: () => time,
    setTimeout: (callback, ms) => { const id = next++; pending.set(id, { callback, at: time + ms }); return id },
    clearTimeout: (id) => { pending.delete(id) },
    advance: (ms) => {
      const end = time + ms
      for (;;) {
        const due = [...pending].filter(([, { at }]) => at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (due === undefined) break
        pending.delete(due[0])
        time = due[1].at
        due[1].callback()
      }
      time = end
    },
  }
}

/** Settings as Electron closes it: `close`, then a refusal while it is unsaved. */
function settings(grace, gate, answer = false) {
  const listeners = new Set()
  const window = {
    unsaved: true,
    destroyed: false,
    asked: 0,
    isDestroyed: () => window.destroyed,
    once: (_event, listener) => listeners.add(listener),
    removeListener: (_event, listener) => listeners.delete(listener),
    destroy: () => window.finish(),
    finish: () => {
      window.destroyed = true
      grace.closed(window)
      for (const listener of [...listeners]) listener()
    },
    unload: (done) => {
      if (window.unsaved) {
        if (grace.refused(window)) return
        gate?.recordUnloadQuestion(window)
        window.asked += 1
        gate?.recordUnloadAnswer(window, answer)
        if (!answer) return
      }
      done()
    },
    close: () => {
      grace.closing(window)
      window.unload(window.finish)
    },
    reload: () => window.unload(() => {}),
  }
  return window
}

// @covers settings-shortcuts-and-desktop-integration: Auxiliary windows fit their display and close by shortcut
test('a window still saving closes by itself, with no question', () => {
  const time = clock()
  const window = settings(createUnloadGrace(time))
  window.close()
  time.advance(UNLOAD_GRACE_RETRY_MS * 2)
  assert.equal(window.destroyed, false)
  window.unsaved = false
  time.advance(UNLOAD_GRACE_RETRY_MS)
  assert.equal(window.destroyed, true)
  assert.equal(window.asked, 0)
  assert.equal(time.pending.size, 0)
})

// @covers settings-shortcuts-and-desktop-integration: Auxiliary windows fit their display and close by shortcut
test('edits that cannot be saved are asked about once the moment is over, and again next time', () => {
  const time = clock()
  const window = settings(createUnloadGrace(time))
  window.close()
  window.close()
  assert.equal(time.pending.size, 1, 'a second close does not start a second wait')
  time.advance(UNLOAD_GRACE_MS + UNLOAD_GRACE_RETRY_MS)
  assert.equal(window.asked, 1)
  time.advance(UNLOAD_GRACE_MS * 2)
  assert.equal(window.asked, 1, 'Keep Editing ends it')
  window.close()
  assert.equal(window.asked, 1)
  time.advance(UNLOAD_GRACE_MS + UNLOAD_GRACE_RETRY_MS)
  assert.equal(window.asked, 2)
})

test('a reload while a close is waiting ends that close', () => {
  const time = clock()
  const window = settings(createUnloadGrace(time))
  window.close()
  window.reload()
  assert.equal(window.asked, 1)
  time.advance(UNLOAD_GRACE_MS * 2)
  assert.equal(window.asked, 1)
  assert.equal(window.destroyed, false)
})

test('a reload asks at once and is never retried as a close', () => {
  const time = clock()
  const window = settings(createUnloadGrace(time))
  window.reload()
  assert.equal(window.asked, 1)
  assert.equal(time.pending.size, 0)
})

// @covers settings-shortcuts-and-desktop-integration: Quitting resolves unsaved Settings edits before shutdown
test('a quit waits for the save, without a question', async () => {
  const time = clock()
  const gate = createUnsavedEditsQuitGate({ timers: time })
  const window = settings(createUnloadGrace(time), gate)
  const quit = gate.closeAll([window])
  time.advance(UNLOAD_GRACE_RETRY_MS)
  window.unsaved = false
  time.advance(UNLOAD_GRACE_RETRY_MS)
  assert.equal(await quit, true)
  assert.equal(window.asked, 0)
})

// @covers settings-shortcuts-and-desktop-integration: Keep Editing cancels the quit
test('a quit asks about what cannot be saved, and Keep Editing cancels it', async () => {
  const time = clock()
  const gate = createUnsavedEditsQuitGate({ timers: time })
  const window = settings(createUnloadGrace(time), gate)
  // A close already waiting when the quit comes is decided with it.
  window.close()
  const quit = gate.closeAll([window])
  time.advance(UNLOAD_GRACE_MS + UNLOAD_GRACE_RETRY_MS)
  assert.equal(await quit, false)
  assert.equal(window.asked, 1)
  assert.equal(window.destroyed, false)
})
