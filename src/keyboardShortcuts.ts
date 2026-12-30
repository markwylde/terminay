import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { AppCommand } from './types/terminay'
import type { KeyboardShortcutSettings } from './types/settings'

type KeyboardLikeEvent = Pick<
  KeyboardEvent | ReactKeyboardEvent,
  'altKey' | 'ctrlKey' | 'key' | 'metaKey' | 'shiftKey'
> & {
  /** The physical key position (`KeyboardEvent.code`), when the caller has it. */
  code?: string
}

export type AppCommandMetadata = {
  command: AppCommand
  title: string
  description: string
  keywords: string
}

export const appCommandMetadata: AppCommandMetadata[] = [
  {
    command: 'new-terminal',
    title: 'New terminal tab',
    description: 'Open a fresh terminal tab in the current project.',
    keywords: 'create new terminal tab open fresh terminal shell',
  },
  {
    command: 'new-project',
    title: 'New project',
    description: 'Add a new project tab and switch to it.',
    keywords: 'create new project add project tab workspace',
  },
  {
    command: 'clear-terminal',
    title: 'Clear terminal',
    description: 'Clear the active terminal viewport and scrollback.',
    keywords: 'clear terminal wipe scrollback screen reset',
  },
  {
    command: 'save-active',
    title: 'Save active tab',
    description: 'Save the active file tab when it has changes.',
    keywords: 'save active file tab write changes',
  },
  {
    command: 'show-dashboard',
    title: 'Show tabs',
    description: 'See every project and tab in this workspace, in Home.',
    keywords: 'show dashboard home overview projects tabs status at a glance',
  },
  {
    command: 'open-recordings',
    title: 'Show recordings',
    description: 'Browse and replay saved terminal recordings in Home.',
    keywords: 'open recordings timeline terminal session replay asciinema cast history',
  },
  {
    command: 'open-settings',
    title: 'Show settings',
    description: 'Configure Terminay and the selected server.',
    keywords: 'open settings preferences configuration',
  },
  {
    command: 'open-macros',
    title: 'Show macros',
    description: 'Manage reusable terminal macros in Settings.',
    keywords: 'open macros commands snippets automation settings',
  },
  {
    command: 'open-performance-log',
    title: 'Show performance log',
    description: 'See CPU, memory, and disk use for this server and its terminals.',
    keywords: 'performance startup timing cpu memory disk slow profiling',
  },
  {
    command: 'open-remote-control',
    title: 'Show remote access',
    description: 'Expose this server and manage saved servers in Settings.',
    keywords: 'remote access control connections pairing servers manage expose trusted devices',
  },
  {
    command: 'open-extensions',
    title: 'Show extensions',
    description: 'Manage extensions on the selected Terminay Server in Settings.',
    keywords: 'extensions plugins npm providers',
  },
  {
    command: 'open-import-export',
    title: 'Show import & export',
    description: 'Copy macros, workflows, profiles, automations, and settings between servers.',
    keywords: 'import export copy sync servers remotes macros workflows bundle backup settings',
  },
  {
    command: 'split-horizontal',
    title: 'Split horizontally',
    description: 'Open a new terminal below the active tab.',
    keywords: 'split horizontal below terminal pane',
  },
  {
    command: 'split-vertical',
    title: 'Split vertically',
    description: 'Open a new terminal to the right of the active tab.',
    keywords: 'split vertical right terminal pane',
  },
  {
    command: 'popout-active',
    title: 'Pop out active tab',
    description: 'Move the active tab into its own window.',
    keywords: 'pop out active terminal tab window',
  },
  {
    command: 'close-active',
    title: 'Close active tab',
    description: 'Close the active terminal, file, or folder tab.',
    keywords: 'close active terminal file folder tab',
  },
  {
    command: 'open-command-bar',
    title: 'Open command bar',
    description: 'Search commands and macros.',
    keywords: 'open command bar launcher palette search commands macros',
  },
  {
    command: 'edit-active-tab',
    title: 'Edit active tab',
    description: 'Rename, colour, or annotate the terminal, file, or folder tab in front.',
    keywords: 'edit active tab rename colour color emoji note terminal file folder settings',
  },
  {
    command: 'edit-active-project',
    title: 'Edit active project',
    description: 'Rename the project in front, or change its root folder, colour, or icon.',
    keywords: 'edit active project rename root folder colour color icon emoji settings',
  },
  {
    command: 'start-dictation',
    title: 'Start dictation',
    description: 'Record speech and type the transcript into the active terminal.',
    keywords: 'dictation voice speech microphone record audio transcribe terminal input',
  },
  {
    command: 'toggle-file-explorer-sidebar',
    title: 'Toggle file explorer sidebar',
    description: 'Show or hide the file explorer sidebar for this project.',
    keywords: 'toggle file explorer sidebar show hide project',
  },
  {
    command: 'toggle-status-bar',
    title: 'Show status bar',
    description: 'Show or hide the status bar along the bottom of the window.',
    keywords: 'toggle show hide status bar footer working directory branch devices connections view',
  },
  {
    command: 'set-project-root-folder-to-working-directory',
    title: 'Set project root folder to working directory',
    description: 'Use the active terminal working directory as this project root folder.',
    keywords: 'set project root folder working directory cwd active terminal root folder',
  },
]

export const defaultKeyboardShortcuts: KeyboardShortcutSettings = {
  'new-terminal': 'CmdOrCtrl+T',
  'new-project': 'CmdOrCtrl+P',
  'show-dashboard': 'CmdOrCtrl+0',
  'clear-terminal': 'CmdOrCtrl+K',
  'open-recordings': '',
  'open-settings': '',
  'open-macros': 'CmdOrCtrl+;',
  'open-performance-log': '',
  'open-remote-control': '',
  'open-extensions': '',
  'open-import-export': '',
  'save-active': 'CmdOrCtrl+S',
  'split-horizontal': 'CmdOrCtrl+Shift+-',
  'split-vertical': 'CmdOrCtrl+Shift+\\',
  'popout-active': 'CmdOrCtrl+Shift+P',
  'close-active': 'CmdOrCtrl+W',
  'open-command-bar': 'CmdOrCtrl+L',
  'edit-active-tab': '',
  'edit-active-project': '',
  'start-dictation': 'CmdOrCtrl+Shift+D',
  'toggle-file-explorer-sidebar': 'CmdOrCtrl+O',
  'toggle-status-bar': '',
  'set-project-root-folder-to-working-directory': 'CmdOrCtrl+R',
}

const modifierAliases = new Map([
  ['cmd', 'CmdOrCtrl'],
  ['command', 'CmdOrCtrl'],
  ['commandorcontrol', 'CmdOrCtrl'],
  ['cmdorctrl', 'CmdOrCtrl'],
  ['ctrl', 'Ctrl'],
  ['control', 'Ctrl'],
  ['alt', 'Alt'],
  ['option', 'Alt'],
  ['shift', 'Shift'],
  ['meta', 'Meta'],
  ['super', 'Meta'],
])

const keyAliases = new Map([
  ['comma', ','],
  ['period', '.'],
  ['space', 'Space'],
  ['plus', '+'],
  ['minus', '-'],
  ['backslash', '\\'],
  ['slash', '/'],
  ['escape', 'Esc'],
  ['return', 'Enter'],
])

const displayModifierOrder = ['CmdOrCtrl', 'Ctrl', 'Alt', 'Shift', 'Meta'] as const
const ignoredCaptureKeys = new Set(['Alt', 'Control', 'Meta', 'Shift'])
const namedKeys = new Set([
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'Backspace',
  'Delete',
  'End',
  'Enter',
  'Esc',
  'Escape',
  'Home',
  'Insert',
  'PageDown',
  'PageUp',
  'Space',
  'Tab',
])

function splitAccelerator(accelerator: string): string[] {
  const placeholder = '\u0000'
  return accelerator
    .replace(/\+\+/g, `+${placeholder}`)
    .split('+')
    .map((part) => part.split(placeholder).join('+').trim())
    .filter(Boolean)
}

export function normalizeAccelerator(accelerator: string): string {
  const parts = splitAccelerator(accelerator)
  if (parts.length === 0) {
    return ''
  }

  const modifiers = new Set<string>()
  let key = ''

  for (const part of parts) {
    const normalizedPart = part.toLowerCase().replace(/[\s-]/g, '')
    const modifier = modifierAliases.get(normalizedPart)
    if (modifier) {
      modifiers.add(modifier)
      continue
    }

    key = keyAliases.get(normalizedPart) ?? part
  }

  const isValidKey =
    namedKeys.has(key) ||
    /^[a-z0-9]+$/i.test(key) ||
    /^[\x21-\x7e]$/.test(key)

  if (!key || !isValidKey) {
    return ''
  }

  const normalizedKey = key.length === 1 && /[a-z]/i.test(key) ? key.toUpperCase() : key
  return [...displayModifierOrder.filter((modifier) => modifiers.has(modifier)), normalizedKey].join('+')
}

export function acceleratorFromKeyboardEvent(event: KeyboardLikeEvent, isMac: boolean): string {
  if (ignoredCaptureKeys.has(event.key)) {
    return ''
  }

  if (isReservedSystemKeyboardEvent(event, isMac)) {
    return ''
  }

  const parts: string[] = []
  if (isMac ? event.metaKey : event.ctrlKey) {
    parts.push('CmdOrCtrl')
  }
  if (event.ctrlKey && (isMac || !parts.includes('CmdOrCtrl'))) {
    parts.push('Ctrl')
  }
  if (event.altKey) {
    parts.push('Alt')
  }
  if (event.shiftKey) {
    parts.push('Shift')
  }
  if (event.metaKey && (!isMac || !parts.includes('CmdOrCtrl'))) {
    parts.push('Meta')
  }

  return normalizeAccelerator([...parts, normalizeEventKey(event.key)].join('+'))
}

export function getCommandShortcut(
  shortcuts: Partial<KeyboardShortcutSettings> | undefined,
  command: AppCommand,
): string {
  return normalizeAccelerator(shortcuts?.[command] ?? defaultKeyboardShortcuts[command] ?? '')
}

export function getCommandShortcutLabel(
  shortcuts: Partial<KeyboardShortcutSettings> | undefined,
  command: AppCommand,
  isMac: boolean,
): string {
  return formatAccelerator(getCommandShortcut(shortcuts, command), isMac)
}

/** A shortcut as the platform writes it: ⇧⌘P on macOS, Ctrl+Shift+P elsewhere. */
export function formatAccelerator(accelerator: string, isMac: boolean): string {
  if (!accelerator) {
    return ''
  }

  return splitAccelerator(accelerator)
    .map((part) => {
      if (part === 'CmdOrCtrl') return isMac ? '⌘' : 'Ctrl'
      if (part === 'Ctrl') return isMac ? '⌃' : 'Ctrl'
      if (part === 'Alt') return isMac ? '⌥' : 'Alt'
      if (part === 'Shift') return isMac ? '⇧' : 'Shift'
      if (part === 'Meta') return isMac ? '⌘' : 'Meta'
      if (part === 'Space') return 'Space'
      return part
    })
    .join(isMac ? '' : '+')
}

/** The key names used by aria-keyshortcuts for a configured accelerator. */
export function formatAriaAccelerator(accelerator: string, isMac: boolean): string | undefined {
  const parts = splitAccelerator(normalizeAccelerator(accelerator))
  const key = parts.pop()
  if (!key) return undefined

  const modifiers = new Set(parts.map((modifier) => {
    if (modifier === 'CmdOrCtrl') return isMac ? 'Meta' : 'Control'
    if (modifier === 'Ctrl') return 'Control'
    return modifier
  }))
  const ariaKey = key === '+' ? 'Plus' : key === 'Esc' ? 'Escape' : key
  return [...modifiers, ariaKey].join('+')
}

export function eventMatchesAccelerator(event: KeyboardLikeEvent, accelerator: string, isMac: boolean): boolean {
  return matchAccelerator(event, accelerator, isMac) !== null
}

/**
 * The characters the key at `code` types without and with Shift on a US
 * layout, for the symbol and digit keys. With Shift held the event reports the
 * shifted character (`_` for `-`), so a shortcut written on the unshifted key
 * is matched by key position, but only when the key reports the US shifted
 * character: on another layout that key types something else and is left to
 * match on its own character.
 */
const usCharactersByCode = new Map<string, readonly [unshifted: string, shifted: string]>([
  ['Minus', ['-', '_']],
  ['Equal', ['=', '+']],
  ['BracketLeft', ['[', '{']],
  ['BracketRight', [']', '}']],
  ['Backslash', ['\\', '|']],
  ['Semicolon', [';', ':']],
  ['Quote', ["'", '"']],
  ['Comma', [',', '<']],
  ['Period', ['.', '>']],
  ['Slash', ['/', '?']],
  ['Backquote', ['`', '~']],
  ['Digit0', ['0', ')']],
  ['Digit1', ['1', '!']],
  ['Digit2', ['2', '@']],
  ['Digit3', ['3', '#']],
  ['Digit4', ['4', '$']],
  ['Digit5', ['5', '%']],
  ['Digit6', ['6', '^']],
  ['Digit7', ['7', '&']],
  ['Digit8', ['8', '*']],
  ['Digit9', ['9', '(']],
])

/**
 * How an event matches an accelerator: on the character it reports (`key`),
 * on its key position (`code`, only for a Shift shortcut on a US symbol or digit
 * key that reports its US shifted character), or not at all (null).
 */
function matchAccelerator(
  event: KeyboardLikeEvent,
  accelerator: string,
  isMac: boolean,
): 'key' | 'code' | null {
  const shortcut = normalizeAccelerator(accelerator)
  if (!shortcut) {
    return null
  }

  if (isReservedSystemAccelerator(shortcut, isMac)) {
    return null
  }

  const parts = splitAccelerator(shortcut)
  const key = parts[parts.length - 1]
  if (!key) {
    return null
  }

  const modifiers = parts.slice(0, -1)
  const required = requiredPhysicalModifiers(modifiers, isMac)
  if (!required) return null
  if (required.control !== event.ctrlKey) return null
  if (required.meta !== event.metaKey) return null
  if (modifiers.includes('Alt') !== event.altKey) return null
  if (modifiers.includes('Shift') !== event.shiftKey) return null

  if (normalizeEventKey(event.key).toLowerCase() === key.toLowerCase()) {
    return 'key'
  }

  // By key position only with Shift and another modifier, so a bare Shift
  // binding never takes over typing a symbol.
  const usCharacters = event.code ? usCharactersByCode.get(event.code) : undefined
  if (
    usCharacters &&
    modifiers.includes('Shift') &&
    modifiers.some((modifier) => modifier !== 'Shift') &&
    usCharacters[0] === key &&
    usCharacters[1] === event.key
  ) {
    return 'code'
  }

  return null
}

/**
 * The physical Control and Meta (Command on macOS) keys an accelerator's
 * modifiers name, matched the way acceleratorFromKeyboardEvent records them:
 * on macOS Command is `CmdOrCtrl` and Control is `Ctrl`; elsewhere Control is
 * `CmdOrCtrl` and Meta is `Meta`. A recorded shortcut therefore always matches
 * the keys it was recorded from. The other platform's spelling (`Meta` on
 * macOS, `Ctrl` elsewhere) names the same key as `CmdOrCtrl`: alongside it, it
 * adds nothing; on its own the recorder never writes it, so it matches nothing
 * (null) and a foreign binding cannot take over a system key.
 */
function requiredPhysicalModifiers(
  modifiers: string[],
  isMac: boolean,
): { control: boolean; meta: boolean } | null {
  const cmdOrCtrl = modifiers.includes('CmdOrCtrl')
  const foreign = modifiers.includes(isMac ? 'Meta' : 'Ctrl')
  if (foreign && !cmdOrCtrl) {
    return null
  }
  return isMac
    ? { control: modifiers.includes('Ctrl'), meta: cmdOrCtrl }
    : { control: cmdOrCtrl, meta: modifiers.includes('Meta') }
}

function normalizeEventKey(key: string): string {
  return key === ' ' ? 'Space' : keyAliases.get(key.toLowerCase()) ?? key
}

export function isReservedSystemAccelerator(accelerator: string, isMac: boolean): boolean {
  if (!isMac) {
    return false
  }

  // Command+Q alone quits on macOS, however the accelerator spells Command.
  const parts = splitAccelerator(normalizeAccelerator(accelerator))
  const key = parts[parts.length - 1]
  if (key !== 'Q') {
    return false
  }

  // Command is spelled CmdOrCtrl or Meta (Electron's native menus read Meta as
  // Command on macOS), so both spellings of Command+Q are reserved.
  const modifiers = parts.slice(0, -1)
  const command = modifiers.includes('CmdOrCtrl') || modifiers.includes('Meta')
  return command && !modifiers.some((modifier) => modifier === 'Ctrl' || modifier === 'Alt' || modifier === 'Shift')
}

function isReservedSystemKeyboardEvent(event: KeyboardLikeEvent, isMac: boolean): boolean {
  return isMac && event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'q'
}

export function findCommandForKeyboardEvent(
  event: KeyboardLikeEvent,
  shortcuts: Partial<KeyboardShortcutSettings> | undefined,
  isMac: boolean,
): AppCommand | null {
  // A shortcut on the character the event reports wins over one that matches
  // only by key position, whatever order the commands are listed in.
  let matchedByCode: AppCommand | null = null
  for (const { command } of appCommandMetadata) {
    const match = matchAccelerator(event, getCommandShortcut(shortcuts, command), isMac)
    if (match === 'key') {
      return command
    }
    if (match === 'code' && matchedByCode === null) {
      matchedByCode = command
    }
  }

  return matchedByCode
}
