import type { MacroLibrary, MacroSettingsClient } from '../../hooks/useMacroSettings'
import { normalizeMacros } from '../../macroSettings'
import type { MacroDefinition, MacroFieldDefinition } from '../../types/macros'
import type { LibrarySource } from '../settings/useLibraryAutosave'

export function serializeMacroFieldOptions(field: MacroFieldDefinition): string {
  return field.options.map((option) => (option.label === option.value ? option.label : `${option.label}|${option.value}`)).join('\n')
}

function parseSelectOptions(text: string, fieldLabel: string) {
  const lines = text
    .split('\n')
    .map((line, index) => ({ index: index + 1, text: line.trim() }))
    .filter((line) => line.text.length > 0)

  if (lines.length === 0) {
    throw new Error(`"${fieldLabel}" needs at least one choice.`)
  }

  const seenValues = new Set<string>()
  return lines.map((line) => {
    const parts = line.text.split('|')
    if (parts.length > 2) {
      throw new Error(`"${fieldLabel}" choice line ${line.index} has too many "|" separators.`)
    }

    const label = parts[0]?.trim() ?? ''
    const value = parts.length === 2 ? parts[1]?.trim() ?? '' : label

    if (!label || !value) {
      throw new Error(`"${fieldLabel}" choice line ${line.index} must be "label|value" or a single label.`)
    }

    if (seenValues.has(value)) {
      throw new Error(`"${fieldLabel}" has the choice value "${value}" more than once.`)
    }

    seenValues.add(value)
    return { label, value }
  })
}

const optionsOf = (macro: MacroDefinition, field: MacroFieldDefinition) =>
  parseSelectOptions(field.optionsText ?? serializeMacroFieldOptions(field), `${macro.title.trim() || 'A macro'}: ${field.label || field.name}`)

/** What the server takes: past these it refuses the macro, or cuts or replaces the text. */
const MAX_STEPS = 256
const MAX_INPUTS = 128
const MAX_TEXT_BYTES = 16_384
const DURATION = /^\s*(?:\d+(?:\.\d+)?|\{[^{}]+\}|\{\{[^{}]+\}\})\s*$/u

const isTooLong = (text: string) => new TextEncoder().encode(text).byteLength > MAX_TEXT_BYTES

/** Why a macro cannot be saved as it is shown; empty when it can. */
export function macroProblems(macro: MacroDefinition): string[] {
  const problems: string[] = []
  if (macro.title.trim() === '') problems.push('A macro needs a name.')
  const name = macro.title.trim() || 'A macro'
  if (isTooLong(macro.title)) problems.push('The macro’s name is larger than 16 KiB.')
  if (isTooLong(macro.description)) problems.push(`"${name}": the description is larger than 16 KiB.`)
  if (macro.steps.length > MAX_STEPS) problems.push(`"${name}" has more than ${MAX_STEPS} steps.`)
  if (macro.fields.length > MAX_INPUTS) problems.push(`"${name}" has more than ${MAX_INPUTS} inputs.`)
  for (const step of macro.steps) {
    if (step.type === 'type' && isTooLong(step.content)) {
      problems.push(`"${name}": a block of text to type is larger than 16 KiB.`)
    }
    if ((step.type === 'wait_time' || step.type === 'wait_inactivity') && !DURATION.test(step.durationSeconds)) {
      problems.push(`"${name}": "${step.durationSeconds}" is not a wait. Use a number of seconds, or an input such as {Delay}.`)
    }
  }
  for (const field of macro.fields) {
    if (field.type !== 'select') continue
    try {
      optionsOf(macro, field)
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error))
    }
  }
  return problems
}

/** Turn an edited macro into what is stored: choices parsed, transient editor text dropped. */
export function prepareMacro(macro: MacroDefinition): MacroDefinition {
  return {
    ...macro,
    fields: macro.fields.map((field) => {
      const { optionsText: _typed, ...persistedField } = field
      if (field.type !== 'select') return persistedField
      let options: MacroFieldDefinition['options']
      try {
        options = optionsOf(macro, field)
      } catch {
        // Only a macro nobody edited gets here: it goes back as it was stored.
        return persistedField
      }
      const defaultValue = String(field.defaultValue ?? '')
      return {
        ...persistedField,
        defaultValue: options.some((option) => option.value === defaultValue) ? defaultValue : options[0]?.value ?? '',
        options,
      }
    }),
  }
}

/** Takes the default a save reset, for an input that has not changed since it was sent. */
export function acknowledgeMacro(macro: MacroDefinition, sent: MacroDefinition, saved: MacroDefinition): MacroDefinition {
  const sentFields = new Map(sent.fields.map((field) => [field.id, field]))
  const savedFields = new Map(saved.fields.map((field) => [field.id, field]))
  let changed = false
  const fields = macro.fields.map((field) => {
    const was = sentFields.get(field.id)
    const now = savedFields.get(field.id)
    if (field.type !== 'select' || was === undefined || now === undefined) return field
    if (field.defaultValue === now.defaultValue || JSON.stringify(field) !== JSON.stringify(was)) return field
    changed = true
    return { ...field, defaultValue: now.defaultValue }
  })
  return changed ? { ...macro, fields } : macro
}

export type MacroLibrarySource = LibrarySource<MacroLibrary, MacroDefinition> & {
  /** Puts the server's own macros back. */
  reset(): Promise<MacroLibrary>
}

export function createMacroLibrarySource(client: MacroSettingsClient): MacroLibrarySource {
  return {
    contentOf: (library) => ({ items: normalizeMacros(library.macros), categories: [...library.categories] }),
    fingerprint: (macro) => JSON.stringify(macro),
    problems: macroProblems,
    send: (content, expectedRevision) =>
      client.saveMacroLibrary(
        { macros: normalizeMacros(content.items.map(prepareMacro)), categories: [...content.categories] },
        expectedRevision,
      ),
    load: () => client.getMacroLibrary(),
    reset: () => client.resetMacros(),
    subscribe: (listener) => client.onMacrosChanged(listener),
    isStale: (error) => /stale|conflict/i.test(error instanceof Error ? error.message : String(error)),
    describeError: (error) => {
      const message = error instanceof Error ? error.message : String(error)
      return /stale|conflict/i.test(message) ? 'These macros keep changing on the server.' : message
    },
    acknowledge: acknowledgeMacro,
  }
}
