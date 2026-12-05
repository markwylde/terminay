import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acceleratorFromKeyboardEvent,
  eventMatchesAccelerator,
  findCommandForKeyboardEvent,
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

// Every recordable modifier combination, on both platforms: a shortcut
// recorded from a key press must fire when the same keys are pressed again.
const modifierCombinations: Modifiers[] = []
for (const metaKey of [false, true]) {
  for (const ctrlKey of [false, true]) {
    for (const altKey of [false, true]) {
      for (const shiftKey of [false, true]) {
        modifierCombinations.push({ metaKey, ctrlKey, altKey, shiftKey })
      }
    }
  }
}

for (const isMac of [true, false]) {
  const platform = isMac ? 'macOS' : 'Windows/Linux'
  for (const modifiers of modifierCombinations) {
    const event = keyEvent('k', modifiers)
    const recorded = acceleratorFromKeyboardEvent(event, isMac)
    test(`${platform}: recorded ${recorded} fires when pressed again`, () => {
      assert.notEqual(recorded, '')
      assert.equal(eventMatchesAccelerator(event, recorded, isMac), true)
    })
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

test('an extra modifier still stops a shortcut from firing', () => {
  // macOS: Cmd+K must not fire on Cmd+Ctrl+K, and Cmd+Ctrl+K must not fire on Cmd+K.
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true }), 'CmdOrCtrl+K', true), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'CmdOrCtrl+Ctrl+K', true), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'CmdOrCtrl+Ctrl+K', true), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'CmdOrCtrl+K', true), false)
  // Windows/Linux: Ctrl+K must not fire on Ctrl+Meta+K, and Ctrl+Meta+K must not fire on Ctrl+K.
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true }), 'CmdOrCtrl+K', false), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'CmdOrCtrl+Meta+K', false), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'CmdOrCtrl+Meta+K', false), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'CmdOrCtrl+K', false), false)
})

test('Alt and Shift must match exactly on a combined binding', () => {
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true, shiftKey: true }), 'CmdOrCtrl+Ctrl+K', true), false)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true, ctrlKey: true }), 'CmdOrCtrl+Ctrl+Shift+K', true), false)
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

test('a shortcut on the plus key fires', () => {
  for (const isMac of [true, false]) {
    const event = keyEvent('+', { metaKey: true, ctrlKey: true })
    const recorded = acceleratorFromKeyboardEvent(event, isMac)
    assert.equal(recorded, isMac ? 'CmdOrCtrl+Ctrl++' : 'CmdOrCtrl+Meta++')
    assert.equal(eventMatchesAccelerator(event, recorded, isMac), true)
    const primaryOnly = keyEvent('+', isMac ? { metaKey: true } : { ctrlKey: true })
    assert.equal(eventMatchesAccelerator(primaryOnly, 'CmdOrCtrl++', isMac), true)
  }
})

test('Command+Q is reserved on macOS however it is written', () => {
  for (const accelerator of ['CmdOrCtrl+Q', 'Meta+Q', 'CmdOrCtrl+Meta+Q', 'cmd+q']) {
    assert.equal(isReservedSystemAccelerator(accelerator, true), true, accelerator)
    assert.equal(eventMatchesAccelerator(keyEvent('q', { metaKey: true }), accelerator, true), false, accelerator)
  }
  assert.equal(isReservedSystemAccelerator('CmdOrCtrl+Ctrl+Q', true), false)
  assert.equal(isReservedSystemAccelerator('CmdOrCtrl+Shift+Q', true), false)
  assert.equal(isReservedSystemAccelerator('Ctrl+Q', true), false)
  assert.equal(isReservedSystemAccelerator('CmdOrCtrl+Q', false), false)
  assert.equal(eventMatchesAccelerator(keyEvent('q', { metaKey: true, ctrlKey: true }), 'CmdOrCtrl+Ctrl+Q', true), true)
})

test('existing single-modifier shortcuts still fire', () => {
  assert.equal(eventMatchesAccelerator(keyEvent('t', { metaKey: true }), 'CmdOrCtrl+T', true), true)
  assert.equal(eventMatchesAccelerator(keyEvent('t', { ctrlKey: true }), 'CmdOrCtrl+T', false), true)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { ctrlKey: true }), 'Ctrl+K', true), true)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'Meta+K', false), true)
  assert.equal(eventMatchesAccelerator(keyEvent('k', { metaKey: true }), 'Ctrl+K', true), false)
})

test('Cmd+Q stays reserved on macOS', () => {
  assert.equal(eventMatchesAccelerator(keyEvent('q', { metaKey: true }), 'CmdOrCtrl+Q', true), false)
})
