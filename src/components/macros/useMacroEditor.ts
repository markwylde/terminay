import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { syncInputsWithSteps, unusedInputNames } from '../../macroScript'
import type { MacroSettingsClient } from '../../hooks/useMacroSettings'
import { moveMacroInLibrary, nextCategoryName, validCategoryName } from '../../shared/macroLibraryGroups'
import type { MacroDefinition, MacroFieldDefinition, MacroFieldValue, MacroStep } from '../../types/macros'
import type { LibraryContent, SaveWhen } from '../settings/libraryAutosave'
import { isTypingInGroup, LIBRARY_STATUS_TEXT, useLibraryAutosave } from '../settings/useLibraryAutosave'
import { libraryKey } from '../settings/retainedLibraries'
import { createMacroLibrarySource, type MacroLibrarySource } from './macroLibrarySource'

function createEmptyMacro(nextIndex: number, category: string): MacroDefinition {
  return {
    id: `macro-${Date.now()}`,
    title: `Macro ${nextIndex}`,
    description: '',
    category,
    submitMode: 'type-only',
    template: '',
    steps: [],
    fields: [],
  }
}

type MacroContent = LibraryContent<MacroDefinition>

/**
 * The macro library being edited. It saves as it changes (rule 33).
 *
 * It lives as long as the Settings surface that calls it, not as long as the
 * Macros category is in view, so what could not be saved is still there when
 * the category is opened again.
 */
export function useMacroEditor(
  /** The connection to `serverId`; undefined while it is out of reach. */
  macroSettingsClient: MacroSettingsClient | undefined,
  reachable: boolean,
  active: boolean,
  serverId: string,
) {
  const source = useMemo(
    () => (macroSettingsClient === undefined ? undefined : createMacroLibrarySource(macroSettingsClient)),
    [macroSettingsClient],
  )
  const { store, snapshot, loadError } = useLibraryAutosave(libraryKey('macros', serverId), source, reachable, active)
  const draft = useMemo(
    () => ({ macros: snapshot.draft.items, categories: snapshot.draft.categories }),
    [snapshot.draft],
  )
  const [selectedMacroId, setSelectedMacroId] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [previewValues, setPreviewValues] = useState<Record<string, Record<string, MacroFieldValue>>>({})
  /** Inputs detection created and the user has not edited, by macro id. Never persisted. */
  const autoFieldIds = useRef(new Map<string, ReadonlySet<string>>())
  /** Set when a macro was just created, so its name is ready to be typed over. */
  const focusTitleFor = useRef<string | null>(null)

  // Until the server's macros have arrived there is nothing to build on.
  const isReady = snapshot.state !== undefined
  const edit = useCallback(
    (update: (current: MacroContent) => MacroContent, when: SaveWhen) => store?.edit(update, when),
    [store],
  )

  // Another server's library starts at its first macro.
  useEffect(() => {
    autoFieldIds.current.clear()
    setSelectedMacroId(isReady ? (store?.snapshot().draft.items[0]?.id ?? null) : null)
  }, [store, isReady])

  const selectedMacro = useMemo(
    () => draft.macros.find((macro) => macro.id === selectedMacroId) ?? null,
    [draft.macros, selectedMacroId],
  )
  const unusedNames = useMemo(
    () => (selectedMacro ? unusedInputNames(selectedMacro.fields, selectedMacro.steps) : new Set<string>()),
    [selectedMacro],
  )

  const updateMacro = useCallback(
    (macroId: string, update: (macro: MacroDefinition) => MacroDefinition, when: SaveWhen) =>
      edit(
        (current) => ({ ...current, items: current.items.map((macro) => (macro.id === macroId ? update(macro) : macro)) }),
        when,
      ),
    [edit],
  )

  const updateSteps = useCallback(
    (macroId: string, steps: MacroStep[]) => {
      const macro = store?.snapshot().draft.items.find((candidate) => candidate.id === macroId)
      if (macro === undefined) return
      const synced = syncInputsWithSteps(macro.fields, autoFieldIds.current.get(macroId) ?? new Set(), steps)
      autoFieldIds.current.set(macroId, synced.autoFieldIds)
      // Typed script saves when it is left: a half-typed one must not run.
      updateMacro(macroId, (current) => ({ ...current, steps, fields: synced.fields }), isTypingInGroup() ? 'leave' : 'now')
    },
    [store, updateMacro],
  )

  const updateField = (fieldId: string, update: (field: MacroFieldDefinition) => MacroFieldDefinition, when: SaveWhen) => {
    if (selectedMacro === null) return
    // An input the user has touched is theirs: detection no longer removes it.
    const auto = new Set(autoFieldIds.current.get(selectedMacro.id) ?? [])
    auto.delete(fieldId)
    autoFieldIds.current.set(selectedMacro.id, auto)
    updateMacro(selectedMacro.id, (macro) => ({
      ...macro,
      fields: macro.fields.map((field) => (field.id === fieldId ? update(field) : field)),
    }), when)
  }

  const addMacro = (category: string) => {
    if (!isReady) return
    const macro = createEmptyMacro(draft.macros.length + 1, draft.categories.includes(category) ? category : '')
    edit((current) => ({ ...current, items: [...current.items, macro] }), 'now')
    setFilter('')
    focusTitleFor.current = macro.id
    setSelectedMacroId(macro.id)
  }

  const duplicateSelectedMacro = () => {
    if (selectedMacro === null) return
    const stamp = Date.now()
    const duplicated: MacroDefinition = {
      ...selectedMacro,
      id: `macro-${stamp}`,
      title: `${selectedMacro.title} copy`,
      steps: selectedMacro.steps.map((step, index) => ({ ...step, id: `step-${stamp}-${index + 1}` })),
      fields: selectedMacro.fields.map((field, index) => ({
        ...field,
        id: `macro-field-${stamp}-${index + 1}`,
        options: field.options.map((option) => ({ ...option })),
      })),
    }
    edit((current) => {
      const items = [...current.items]
      items.splice(items.findIndex((macro) => macro.id === selectedMacro.id) + 1, 0, duplicated)
      return { ...current, items }
    }, 'now')
    setSelectedMacroId(duplicated.id)
  }

  const deleteSelectedMacro = () => {
    if (selectedMacro === null) return
    const index = draft.macros.findIndex((macro) => macro.id === selectedMacro.id)
    const remaining = draft.macros.filter((macro) => macro.id !== selectedMacro.id)
    edit((current) => ({ ...current, items: current.items.filter((macro) => macro.id !== selectedMacro.id) }), 'now')
    setSelectedMacroId((remaining[index] ?? remaining[index - 1])?.id ?? null)
  }

  const setCategories = (update: (current: MacroContent) => MacroContent) => edit(update, 'now')

  const createCategory = (): string => {
    const name = nextCategoryName(draft.categories)
    setCategories((current) => ({ ...current, categories: [...current.categories, name] }))
    return name
  }

  const renameCategory = (category: string, proposed: string): boolean => {
    const name = validCategoryName(proposed, draft.categories, category)
    if (name === null) return false
    if (name === category) return true
    setCategories((current) => ({
      categories: current.categories.map((existing) => (existing === category ? name : existing)),
      items: current.items.map((macro) => (macro.category === category ? { ...macro, category: name } : macro)),
    }))
    return true
  }

  const removeCategory = (category: string) => {
    setCategories((current) => ({
      categories: current.categories.filter((existing) => existing !== category),
      items: current.items.map((macro) => (macro.category === category ? { ...macro, category: '' } : macro)),
    }))
  }

  /** Assigns the selected macro to a category, creating it if it is new. */
  const assignNewCategory = (proposed: string) => {
    if (selectedMacro === null) return
    const trimmed = proposed.trim().replace(/\s+/g, ' ')
    if (trimmed.length === 0) return
    const existing = draft.categories.find((name) => name.toLowerCase() === trimmed.toLowerCase())
    const name = existing ?? validCategoryName(trimmed, draft.categories)
    if (name === null) return
    setCategories((current) => ({
      categories: existing === undefined ? [...current.categories, name] : current.categories,
      items: current.items.map((macro) => (macro.id === selectedMacro.id ? { ...macro, category: name } : macro)),
    }))
  }

  const moveMacro = (macroId: string, target: Parameters<typeof moveMacroInLibrary>[2]) =>
    setCategories((current) => ({ ...current, items: moveMacroInLibrary(current.items, macroId, target, current.categories) }))

  const reorderMacros = (orderedIds: readonly string[]) => {
    const byId = new Map(draft.macros.map((macro) => [macro.id, macro]))
    const reordered = orderedIds.map((id) => byId.get(id)).filter((macro): macro is MacroDefinition => macro !== undefined)
    if (reordered.length === draft.macros.length) setCategories((current) => ({ ...current, items: reordered }))
  }

  const reorderCategories = (categories: readonly string[]) =>
    setCategories((current) => ({ ...current, categories: [...categories] }))

  // Asked of the store's source, so Try again uses the connection of then.
  const reset = () => store?.replace((source) => (source as MacroLibrarySource).reset())

  return {
    supportsCategories: snapshot.state?.supportsCategories ?? false,
    draft,
    loadError,
    isReady,
    isDirty: snapshot.isDirty,
    /** What the page header says about saving. */
    statusText: LIBRARY_STATUS_TEXT[snapshot.status],
    problems: snapshot.problems,
    refusal: snapshot.refusal,
    unsavedMacroIds: snapshot.unsavedIds,
    filter,
    setFilter,
    selectedMacro,
    selectedMacroId,
    selectMacro: setSelectedMacroId,
    unusedNames,
    previewValues,
    setPreviewValues,
    focusTitleFor,
    updateMacro,
    updateSteps,
    updateField,
    addMacro,
    duplicateSelectedMacro,
    deleteSelectedMacro,
    createCategory,
    renameCategory,
    removeCategory,
    assignNewCategory,
    moveMacro,
    reorderMacros,
    reorderCategories,
    /** The store itself, for leaving: it answers for now, not for the last render. */
    store,
    reset,
  }
}

export type MacroEditor = ReturnType<typeof useMacroEditor>
