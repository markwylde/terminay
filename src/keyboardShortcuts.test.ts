import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acceleratorFromKeyboardEvent,
  eventMatchesAccelerator,
  findCommandForKeyboardEvent,
  formatAriaAccelerator,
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

// @covers settings-shortcuts-and-desktop-integration: Recorded keyboard shortcuts fire on their exact keys
test('macOS: Cmd+Ctrl+K is recorded as CmdOrCtrl+Ctrl+K and fires its command', () => {
  const event = keyEvent('k', { metaKey: true, ctrlKey: true })
  assert.equal(acceleratorFromKeyboardEvent(event, true), 'CmdOrCtrl+Ctrl+K')
  assert.equal(
    findCommandForKeyboardEvent(event, { 'new-terminal': 'CmdOrCtrl+Ctrl+K' }, true),
    'new-terminal',
  )
})

// @covers settings-shortcuts-and-desktop-integration: Recorded keyboard shortcuts fire on their exact keys
test('Windows/Linux: Ctrl+Meta+K is recorded as CmdOrCtrl+Meta+K and fires its command', () => {
  const event = keyEvent('k', { metaKey: true, ctrlKey: true })
  assert.equal(acceleratorFromKeyboardEvent(event, false), 'CmdOrCtrl+Meta+K')
  assert.equal(
    findCommandForKeyboardEvent(event, { 'new-terminal': 'CmdOrCtrl+Meta+K' }, false),
    'new-terminal',
  )
})

// @covers settings-shortcuts-and-desktop-integration: Recorded keyboard shortcuts fire on their exact keys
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

// @covers settings-shortcuts-and-desktop-integration: Command+Q stays reserved on macOS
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

// With Shift held the browser reports the shifted character (`_`, `|`) as
// event.key, so default shortcuts written on the unshifted key must also match
// the physical key (event.code). Issue #750.
function codeEvent(key: string, code: string, modifiers: Modifiers = {}) {
  return { ...keyEvent(key, modifiers), code }
}

// @covers settings-shortcuts-and-desktop-integration: Shifted symbol shortcuts fire on their key position
test('default split shortcuts fire when Shift turns - into _ and \\ into |', () => {
  const macHorizontal = codeEvent('_', 'Minus', { metaKey: true, shiftKey: true })
  const macVertical = codeEvent('|', 'Backslash', { metaKey: true, shiftKey: true })
  const pcHorizontal = codeEvent('_', 'Minus', { ctrlKey: true, shiftKey: true })
  const pcVertical = codeEvent('|', 'Backslash', { ctrlKey: true, shiftKey: true })

  assert.equal(findCommandForKeyboardEvent(macHorizontal, undefined, true), 'split-horizontal')
  assert.equal(findCommandForKeyboardEvent(macVertical, undefined, true), 'split-vertical')
  assert.equal(findCommandForKeyboardEvent(pcHorizontal, undefined, false), 'split-horizontal')
  assert.equal(findCommandForKeyboardEvent(pcVertical, undefined, false), 'split-vertical')
})

// Every US-layout symbol and digit key: a Shift shortcut written on the
// unshifted character fires from the shifted character its key reports.
const shiftedByCode: Array<[code: string, unshifted: string, shifted: string]> = [
  ['Minus', '-', '_'],
  ['Equal', '=', '+'],
  ['BracketLeft', '[', '{'],
  ['BracketRight', ']', '}'],
  ['Backslash', '\\', '|'],
  ['Semicolon', ';', ':'],
  ['Quote', "'", '"'],
  ['Comma', ',', '<'],
  ['Period', '.', '>'],
  ['Slash', '/', '?'],
  ['Backquote', '`', '~'],
  ['Digit0', '0', ')'],
  ['Digit1', '1', '!'],
  ['Digit2', '2', '@'],
  ['Digit3', '3', '#'],
  ['Digit4', '4', '$'],
  ['Digit5', '5', '%'],
  ['Digit6', '6', '^'],
  ['Digit7', '7', '&'],
  ['Digit8', '8', '*'],
  ['Digit9', '9', '('],
]

for (const isMac of [true, false]) {
  const platform = isMac ? 'macOS' : 'Windows/Linux'
  const primary: Modifiers = isMac ? { metaKey: true } : { ctrlKey: true }
  for (const [code, unshifted, shifted] of shiftedByCode) {
    test(`${platform}: CmdOrCtrl+Shift+${unshifted} fires on ${code} reporting ${shifted}`, () => {
      const event = codeEvent(shifted, code, { ...primary, shiftKey: true })
      assert.equal(eventMatchesAccelerator(event, `CmdOrCtrl+Shift+${unshifted}`, isMac), true)
    })
  }

  test(`${platform}: the CmdOrCtrl+Shift+Minus spelling fires on Minus`, () => {
    const event = codeEvent('_', 'Minus', { ...primary, shiftKey: true })
    assert.equal(eventMatchesAccelerator(event, 'CmdOrCtrl+Shift+Minus', isMac), true)
  })

  test(`${platform}: the split shortcut needs Shift and no extra modifier`, () => {
    assert.equal(findCommandForKeyboardEvent(codeEvent('-', 'Minus', primary), undefined, isMac), null)
    assert.equal(
      findCommandForKeyboardEvent(codeEvent('_', 'Minus', { ...primary, shiftKey: true, altKey: true }), undefined, isMac),
      null,
    )
    const extra: Modifiers = isMac ? { ctrlKey: true } : { metaKey: true }
    assert.equal(
      findCommandForKeyboardEvent(codeEvent('_', 'Minus', { ...primary, ...extra, shiftKey: true }), undefined, isMac),
      null,
    )
  })

  test(`${platform}: a shortcut without Shift does not match by key position`, () => {
    // On a layout where the US `;` position types another character.
    const event = codeEvent('ö', 'Semicolon', primary)
    assert.equal(eventMatchesAccelerator(event, 'CmdOrCtrl+;', isMac), false)
    assert.equal(eventMatchesAccelerator(codeEvent(';', 'Semicolon', primary), 'CmdOrCtrl+;', isMac), true)
  })

  test(`${platform}: an event without a code matches on its character only`, () => {
    assert.equal(findCommandForKeyboardEvent(keyEvent('_', { ...primary, shiftKey: true }), undefined, isMac), null)
    assert.equal(
      findCommandForKeyboardEvent(keyEvent('_', { ...primary, shiftKey: true }), { 'toggle-status-bar': 'CmdOrCtrl+Shift+_' }, isMac),
      'toggle-status-bar',
    )
  })

  test(`${platform}: a shortcut on the shifted character wins over the key position`, () => {
    // toggle-status-bar is listed after split-horizontal.
    const event = codeEvent('_', 'Minus', { ...primary, shiftKey: true })
    assert.equal(
      findCommandForKeyboardEvent(event, { 'toggle-status-bar': 'CmdOrCtrl+Shift+_' }, isMac),
      'toggle-status-bar',
    )
  })
}

test('a key position matches only when it reports the US shifted character', () => {
  // German layout: the US Minus position types ß/?, and `-`/`_` sits on Slash.
  assert.equal(findCommandForKeyboardEvent(codeEvent('?', 'Minus', { metaKey: true, shiftKey: true }), undefined, true), null)
  assert.equal(
    eventMatchesAccelerator(codeEvent('_', 'Slash', { metaKey: true, shiftKey: true }), 'CmdOrCtrl+Shift+/', true),
    false,
  )
  // macOS Option composes another character, so ⌘⌥⇧- does not match by position.
  assert.equal(
    eventMatchesAccelerator(codeEvent('—', 'Minus', { metaKey: true, altKey: true, shiftKey: true }), 'CmdOrCtrl+Alt+Shift+-', true),
    false,
  )
  // A mismatched or unmapped code does not match.
  assert.equal(eventMatchesAccelerator(codeEvent('_', 'Equal', { ctrlKey: true, shiftKey: true }), 'CmdOrCtrl+Shift+-', false), false)
  assert.equal(eventMatchesAccelerator(codeEvent('_', 'IntlBackslash', { ctrlKey: true, shiftKey: true }), 'CmdOrCtrl+Shift+-', false), false)
  assert.equal(eventMatchesAccelerator(codeEvent('-', 'NumpadSubtract', { ctrlKey: true, shiftKey: true }), 'CmdOrCtrl+Shift+-', false), true)
})

test('a bare Shift binding never matches by key position', () => {
  for (const isMac of [true, false]) {
    assert.equal(eventMatchesAccelerator(codeEvent('?', 'Slash', { shiftKey: true }), 'Shift+/', isMac), false)
    assert.equal(eventMatchesAccelerator(codeEvent('!', 'Digit1', { shiftKey: true }), 'Shift+1', isMac), false)
  }
})

test('between two key-position matches the first listed command runs', () => {
  const event = codeEvent('!', 'Digit1', { metaKey: true, shiftKey: true })
  const shortcuts = { 'open-macros': 'CmdOrCtrl+Shift+1', 'toggle-status-bar': 'CmdOrCtrl+Shift+1' }
  assert.equal(findCommandForKeyboardEvent(event, shortcuts, true), 'open-macros')
})

test('Desktop window input dispatch runs a command once per press', async () => {
  const { readFile } = await import('node:fs/promises')
  const main = await readFile(new URL('../electron/main.ts', import.meta.url), 'utf8')
  const start = main.indexOf('function bindAppShortcuts')
  const source = main.slice(start, main.indexOf('\nfunction ', start + 1))
  assert.match(source, /event\.preventDefault\(\);\s*(\/\/[^\n]*\n\s*)?if \(input\.isAutoRepeat\) return;/u)
})

test('Desktop window input dispatch forwards the key position', async () => {
  const { readFile } = await import('node:fs/promises')
  const main = await readFile(new URL('../electron/main.ts', import.meta.url), 'utf8')
  const start = main.indexOf('function bindAppShortcuts')
  assert.notEqual(start, -1, 'bindAppShortcuts must exist')
  const source = main.slice(start, main.indexOf('\nfunction ', start + 1))
  assert.match(source, /findCommandForKeyboardEvent\(\s*\{[^}]*\bcode:\s*input\.code\b/u)
})

test('formats accessibility shortcut names on macOS and Windows/Linux', () => {
  assert.equal(formatAriaAccelerator('CmdOrCtrl+Alt+T', false), 'Control+Alt+T')
  assert.equal(formatAriaAccelerator('CmdOrCtrl+Alt+T', true), 'Meta+Alt+T')
  assert.equal(formatAriaAccelerator('CmdOrCtrl+Ctrl+Shift+T', true), 'Meta+Control+Shift+T')
  assert.equal(formatAriaAccelerator('CmdOrCtrl+Meta+T', false), 'Control+Meta+T')
  assert.equal(formatAriaAccelerator('CmdOrCtrl+Esc', false), 'Control+Escape')
  assert.equal(formatAriaAccelerator('CmdOrCtrl++', true), 'Meta+Plus')
  assert.equal(formatAriaAccelerator('Alt+Space', true), 'Alt+Space')
  assert.equal(formatAriaAccelerator('Alt+ArrowUp', false), 'Alt+ArrowUp')
  assert.equal(formatAriaAccelerator('Ctrl+Return', true), 'Control+Enter')
  assert.equal(formatAriaAccelerator('CmdOrCtrl+Ctrl+T', false), 'Control+T')
  assert.equal(formatAriaAccelerator('CmdOrCtrl+Meta+T', true), 'Meta+T')
  assert.equal(formatAriaAccelerator('', false), undefined)
})
