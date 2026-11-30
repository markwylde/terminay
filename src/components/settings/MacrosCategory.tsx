import { Banner, Button, Choice, EmptyState, Field, Form, Row, Section, useConfirm } from '@terminay/design-system'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { SharedMacroLibraryPane } from '../../shared/SharedMacroLibraryPane'
import { type SettingsCategoryParts, SettingsListColumn, useSettingsShellNavigation } from '../../shared/SharedSettingsRouteBody'
import { MacroInputsTable } from '../macros/MacroInputsTable'
import { MacroPreview } from '../macros/MacroPreview'
import { MacroScriptEditor } from '../macros/MacroScriptEditor'
import type { MacroEditor } from '../macros/useMacroEditor'
import { NewCategoryField } from './NewCategoryField'
import '../macros/MacrosCategory.css'

type LibraryProps = Parameters<typeof SharedMacroLibraryPane>[0]

/** The library inside the list column: choosing a macro moves a narrow Settings to its detail. */
function MacroLibraryColumn({ onSelect, onCreate, ...props }: LibraryProps) {
  const { showDetail } = useSettingsShellNavigation()
  return (
    <SharedMacroLibraryPane
      {...props}
      onSelect={(macroId) => {
        onSelect(macroId)
        showDetail()
      }}
      onCreate={(category) => {
        onCreate(category)
        showDetail()
      }}
    />
  )
}

/** New macro in the list header, which also moves a narrow Settings to the new macro. */
function NewMacroButton({ disabled, onCreate }: Readonly<{ disabled: boolean; onCreate: () => void }>) {
  const { showDetail } = useSettingsShellNavigation()
  return (
    <Button
      off={disabled}
      onClick={() => {
        onCreate()
        showDetail()
      }}
    >
      New macro
    </Button>
  )
}

const NEW_CATEGORY = '\u0000new'

/**
 * The Macros category of Settings: the library in the list column and the
 * selected macro's script, inputs and preview in the detail.
 *
 * The pending change set lives in the editor the caller owns, so this view can
 * come and go with the category without losing edits.
 */
export function MacrosCategory({
  editor,
  render,
}: Readonly<{ editor: MacroEditor; render: (parts: SettingsCategoryParts) => ReactNode }>) {
  const {
    base,
    draft,
    loadError,
    isReady,
    isSaving,
    isDirty,
    errorText,
    saveState,
    unsavedMacroIds,
    filter,
    setFilter,
    selectedMacro,
    selectedMacroId,
    unusedNames,
    previewValues,
    setPreviewValues,
    focusTitleFor,
    updateMacro,
    updateSteps,
    updateField,
  } = editor
  const confirm = useConfirm()
  const [isNamingCategory, setIsNamingCategory] = useState(false)
  const titleInput = useRef<HTMLInputElement | null>(null)

  const selectMacro = (macroId: string) => {
    editor.selectMacro(macroId)
    setIsNamingCategory(false)
  }

  // Focus moves as the new macro is drawn, not a frame later: a later move
  // would take the caret from wherever the user had already gone on to type.
  useLayoutEffect(() => {
    if (selectedMacroId === null || focusTitleFor.current !== selectedMacroId) return
    focusTitleFor.current = null
    titleInput.current?.focus()
    titleInput.current?.select()
  }, [focusTitleFor, selectedMacroId])

  const canManageCategories = base.supportsCategories
  const selectedCategory = selectedMacro !== null && draft.categories.includes(selectedMacro.category) ? selectedMacro.category : ''

  const list = (
    <SettingsListColumn
      title="Macros"
      action={<NewMacroButton disabled={!isReady} onCreate={() => editor.addMacro('')} />}
    >
      <MacroLibraryColumn
        embedded
        activeMacroId={selectedMacroId}
        canManageCategories={canManageCategories}
        categories={draft.categories}
        filter={filter}
        isLoading={!isReady}
        macros={draft.macros.map((macro) => ({
          id: macro.id,
          title: macro.title,
          category: macro.category,
          isUnsaved: unsavedMacroIds.has(macro.id),
          searchText: `${macro.description}\n${macro.steps.map((step) => (step.type === 'type' ? step.content : '')).join('\n')}`,
        }))}
        onCreate={editor.addMacro}
        onCreateCategory={editor.createCategory}
        onFilterChange={setFilter}
        onMoveMacro={editor.moveMacro}
        onRemoveCategory={editor.removeCategory}
        onRenameCategory={editor.renameCategory}
        onReorderCategories={editor.reorderCategories}
        onReorder={editor.reorderMacros}
        onSelect={selectMacro}
      />
    </SettingsListColumn>
  )

  const commitCategory = (value: string) => {
    setIsNamingCategory(false)
    editor.assignNewCategory(value)
  }

  const detailActions = (
    <>
      <span
        className={`settings-status macro-save-state${isDirty ? ' macro-save-state--dirty' : ''}`}
        role="status"
        aria-live="polite"
      >
        {saveState}
      </span>
      <Button
        kind="primary"
        off={!isDirty}
        busy={isSaving}
        onClick={() => void editor.save()}
        aria-keyshortcuts="Meta+S Control+S"
      >
        Save
      </Button>
      <Button off={!isDirty || isSaving} onClick={editor.discard}>
        Discard
      </Button>
    </>
  )

  const deleteMacro = async (title: string) => {
    const yes = await confirm({
      title: `Delete ${title || 'this macro'}?`,
      body: 'The macro leaves the list now and is deleted when you save. Until then, Discard brings it back.',
      verb: 'Delete',
    })
    if (yes) editor.deleteSelectedMacro()
  }

  const resetMacros = async () => {
    const yes = await confirm({
      title: 'Reset all macros?',
      body: 'Every macro and category on this server is replaced with the starter set, including changes you have not saved. This cannot be undone.',
      verb: 'Reset',
    })
    if (yes) void editor.reset()
  }

  const detail = (
    <>
      {loadError ? <Banner role="alert" title="Macros could not be loaded" detail={loadError.message} /> : null}
      {errorText ? (
        <Banner role="alert" title="Not saved" detail={errorText} data={{ 'data-macro-save-error': '' }} />
      ) : null}

      {selectedMacro === null ? (
        <Section title="Macros">
          <Form card label="Macros">
            <EmptyState
              text={
                draft.macros.length === 0
                  ? 'No macros yet. Create one with New macro.'
                  : 'No macro is selected. Choose one from the list, or create a new one.'
              }
            />
          </Form>
        </Section>
      ) : (
        <>
          <Section title="Macro">
            <Form card label="Macro">
              <Field
                label="Name"
                aria-label="Macro name"
                inputRef={(element: HTMLInputElement | null) => {
              titleInput.current = element
            }}
                value={selectedMacro.title}
                placeholder="Macro name"
                onChange={(title) => updateMacro(selectedMacro.id, (macro) => ({ ...macro, title }))}
              />
              <Field
                label="Description"
                value={selectedMacro.description}
                placeholder="Describe what this macro does…"
                onChange={(description) => updateMacro(selectedMacro.id, (macro) => ({ ...macro, description }))}
              />
              {!canManageCategories ? null : isNamingCategory ? (
                <NewCategoryField onCommit={commitCategory} onCancel={() => setIsNamingCategory(false)} />
              ) : (
                <Choice
                  label="Category"
                  value={selectedCategory}
                  options={[
                    ...draft.categories.map((category) => ({ value: category, label: category })),
                    { value: '', label: 'No category' },
                    { value: NEW_CATEGORY, label: 'New category…' },
                  ]}
                  onChange={(value) => {
                    if (value === NEW_CATEGORY) {
                      setIsNamingCategory(true)
                      return
                    }
                    updateMacro(selectedMacro.id, (macro) => ({ ...macro, category: value }))
                  }}
                />
              )}
            </Form>
          </Section>

          {/* Not named "Text to type": that is the name of each text block in the editor. */}
          <Section title="What it types">
            <Form card label="What it types">
              <div className="tds-card-part macro-card-part macro-card-part--flush">
                <MacroScriptEditor
                  key={selectedMacro.id}
                  steps={selectedMacro.steps}
                  onChange={(steps) => updateSteps(selectedMacro.id, steps)}
                />
                <p className="tds-help macro-card-note">Sent to the active terminal, top to bottom.</p>
              </div>
            </Form>
          </Section>

          <MacroInputsTable
            fields={selectedMacro.fields}
            unusedNames={unusedNames}
            onUpdate={updateField}
            onRemove={(fieldId) =>
              updateMacro(selectedMacro.id, (macro) => ({ ...macro, fields: macro.fields.filter((field) => field.id !== fieldId) }))
            }
          />

          <MacroPreview
            macro={selectedMacro}
            values={previewValues[selectedMacro.id] ?? {}}
            onValueChange={(name, value) =>
              setPreviewValues((current) => ({ ...current, [selectedMacro.id]: { ...current[selectedMacro.id], [name]: value } }))
            }
          />

          <Section title="Manage">
            <Form card label="Manage">
              <Row
                title="Duplicate this macro"
                detail="Makes a copy with the same text and inputs."
                wrap
                action={<Button onClick={editor.duplicateSelectedMacro}>Duplicate</Button>}
              />
              <Row
                title="Delete this macro"
                detail="It is deleted when you save."
                wrap
                action={
                  <Button kind="danger" onClick={() => void deleteMacro(selectedMacro.title)}>
                    Delete…
                  </Button>
                }
              />
              <Row
                title="Reset all macros to the starter set"
                detail="Replaces every macro on this server."
                wrap
                action={
                  <Button kind="danger" onClick={() => void resetMacros()}>
                    Reset…
                  </Button>
                }
              />
            </Form>
          </Section>
        </>
      )}
    </>
  )

  return render({
    list,
    detail,
    detailTitle: selectedMacro?.title || 'Macros',
    detailActions,
  })
}
