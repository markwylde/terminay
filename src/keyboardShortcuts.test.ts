import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acceleratorFromKeyboardEvent,
  eventMatchesAccelerator,
  findCommandForKeyboardEvent,
  getCommandShortcutLabel,
  isReservedSystemAccelerator,
} from './keyboardShortcuts.ts'

type Modifiers = { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean }

function keyEvent(key: string, modifiers: Modifiers = {}) {
  return {
    key,
    metaKey: modifiers.metaKey ?? false,
    ctrlKey: modifiers.ctrlKey ?? false,
    altKey: modifiers.altKey ?? false,
    shiftKey: modifiers.shiftKey ?? false,
  }
}

// Every combination of Command/Meta and Control, with or without Shift (and
// Alt off macOS, where Option composes a different character), on both
// platforms: a shortcut recorded from a key press must fire when the same
// keys are pressed again.
for (const isMac of [true, false]) {
  const platform = isMac ? 'macOS' : 'Windows/Linux'
  for (const metaKey of [false, true]) {
    for (const ctrlKey of [false, true]) {
      for (const altKey of isMac ? [false] : [false, true]) {
        for (const shiftKey of [false, true]) {
          if (!metaKey && !ctrlKey) continue
          const event = keyEvent('k', { metaKey, ctrlKey, altKey, shiftKey })
          const recorded = acceleratorFromKeyboardEvent(event, isMac)
          test(`${platform}: recorded ${recorded} fires when pressed again`, () => {
            assert.notEqual(recorded, '')
            assert.equal(eventMatchesAccelerator(event, recorded, isMac), true)
          })
        }
      }
    }
  }
}

test('macOS: Cmd+Ctrl+K is recorded as CmdOrCtrl+Ctrl+K and fires its command', () => {
  const event = keyEvent('k', { metaKey: true, ctrlKey: true })
  assert.equal(acceleratorFromKeyboardEvent(event, true), 'CmdOrCtrl+Ctrl+K')
  assert.equal(
    findCommandForKeyboardEvent(event, { 'new-terminal': 'CmdOrCtrl+Ctrl+K' }, true),
    'new-terminal',
  )
})

test('Windows/Linux: Ctrl+Meta+K is recorded as CmdOrCtrl+Meta+K and fires its command', () => {
  const event = keyEvent('k', { metaKey: true, ctrlKey: true })
  assert.equal(acceleratorFromKeyboardEvent(event, false), 'CmdOrCtrl+Meta+K')
  assert.equal(
    findCommandForKeyboardEvent(event, { 'new-terminal': 'CmdOrCtrl+Meta+K' }, false),
    'new-terminal',
  )
})

test('an extra or missing modifier stops a shortcut from firing', () => {
  // macOS
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true }), 'CmdOrCtrl+K', true), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'CmdOrCtrl+Ctrl+K', true), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'CmdOrCtrl+Ctrl+K', true), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'CmdOrCtrl+K', true), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true, shiftKey: true }), 'CmdOrCtrl+Ctrl+K', true), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true }), 'CmdOrCtrl+Ctrl+Shift+K', true), false)
  // Windows/Linux
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true }), 'CmdOrCtrl+K', false), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'CmdOrCtrl+Meta+K', false), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'CmdOrCtrl+Meta+K', false), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'CmdOrCtrl+K', false), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true, altKey: true }), 'CmdOrCtrl+Meta+K', false), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true }), 'CmdOrCtrl+Alt+Meta+K', false), false)
})

test('the secondary modifier alone matches only itself', () => {
  // macOS: Ctrl+K fires on Control+K, not on Command+K.
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'Ctrl+K', true), true)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'Ctrl+K', true), false)
  // Windows/Linux: Meta+K fires on Meta+K, not on Ctrl+K.
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'Meta+K', false), true)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'Meta+K', false), false)
})

test("the other platform's spelling on its own fires nothing", () => {
  // macOS never records Meta, and Windows/Linux never records Ctrl, on their own.
  for (const key of ['k', 'c', 'v']) {
    assert.equal(eventMatchesAccelerator(keyEvent(key, { metaKey: true }), `Meta+${key}`, true), false)
    assert.equal(eventMatchesAccelerator(keyEvent(key, { ctrlKey: true }), `Meta+${key}`, true), false)
    assert.equal(eventMatchesAccelerator(keyEvent(key, { ctrlKey: true }), `Ctrl+${key}`, false), false)
    assert.equal(eventMatchesAccelerator(keyEvent(key, { metaKey: true }), `Ctrl+${key}`, false), false)
  }
  assert.equal(findCommandForKeyboardEvent(keyEvent('c', { metaKey: true }), { 'open-recordings': 'Meta+C' }, true), null)
})

test("the other platform's spelling alongside CmdOrCtrl names the same key", () => {
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'CmdOrCtrl+Meta+K', true), true)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'CmdOrCtrl+Ctrl+K', false), true)
})

test('a shortcut on the plus key fires and is labelled', () => {
  for (const isMac of [true, false]) {
    const event = keyEvent('+', { metaKey: true, ctrlKey: true })
    const recorded = acceleratorFromKeyboardEvent(event, isMac)
    assert.equal(recorded, isMac ? 'CmdOrCtrl+Ctrl++' : 'CmdOrCtrl+Meta++')
    assert.equal(eventMatchesAccelerator(event, recorded, isMac), true)
    const primaryOnly = keyEvent('+', isMac ? { metaKey: true } : { ctrlKey: true })
    assert.equal(eventMatchesAccelerator(primaryOnly, 'CmdOrCtrl++', isMac), true)
  }
  assert.equal(getCommandShortcutLabel({ 'new-terminal': 'CmdOrCtrl+Ctrl++' }, 'new-terminal', true), '⌘⌃+')
  assert.equal(getCommandShortcutLabel({ 'new-terminal': 'CmdOrCtrl+Meta++' }, 'new-terminal', false), 'Ctrl+Meta++')
})

test('named keys match the way the recorder writes them', () => {
  assert.equal(eventMatchesAccelerator(keyEvent('Escape', { metaKey: true, ctrlKey: true }), 'CmdOrCtrl+Ctrl+Esc', true), true)
  assert.equal(eventMatchesAccelerator(keyEvent(' ', { ctrlKey: true, metaKey: true }), 'CmdOrCtrl+Meta+Space', false), true)
  assert.equal(eventMatchesAccelerator(keyEvent('Enter', { metaKey: true }), 'CmdOrCtrl+Return', true), true)
})

test('Command+Q is reserved on macOS however it is written', () => {
  for (const accelerator of ['CmdOrCtrl+Q', 'Meta+Q', 'CmdOrCtrl+Meta+Q', 'cmd+q', 'Super+Q']) {
    assert.equal(isReservedSystemAccelerator(accelerator, true), true, accelerator)
    assert.equal(eventMatchesAccelerator(keyEvent('q', { metaKey: true }), accelerator, true), false, accelerator)
  }
  assert.equal(findCommandForKeyboardEvent(keyEvent('q', { metaKey: true }), { 'new-terminal': 'Meta+Q' }, true), null)
  assert.equal(acceleratorFromKeyboardEvent(keyEvent('q', { metaKey: true }), true), '')

  for (const accelerator of ['CmdOrCtrl+Ctrl+Q', 'CmdOrCtrl+Shift+Q', 'CmdOrCtrl+Alt+Q', 'Ctrl+Q', 'Q']) {
    assert.equal(isReservedSystemAccelerator(accelerator, true), false, accelerator)
  }
  assert.equal(isReservedSystemAccelerator('CmdOrCtrl+Q', false), false)
  assert.equal(isReservedSystemAccelerator('Meta+Q', false), false)

  const commandControlQ = keyEvent('q', { metaKey: true, ctrlKey: true })
  assert.equal(acceleratorFromKeyboardEvent(commandControlQ, true), 'CmdOrCtrl+Ctrl+Q')
  assert.equal(eventMatchesAccelerator(commandControlQ, 'CmdOrCtrl+Ctrl+Q', true), true)
  assert.equal(eventMatchesAccelerator(keyEvent('q', { metaKey: true }), 'Meta+Q', false), true)
})

test('existing single-modifier shortcuts still fire', () => {
  assert.equal(eventMatchesAccelerator(keyEvent('t', { metaKey: true }), 'CmdOrCtrl+T', true), true)
  assert.equal(eventMatchesAccelerator(keyEvent('t', { ctrlKey: true }), 'CmdOrCtrl+T', false), true)
})
