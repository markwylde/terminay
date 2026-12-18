import { WORKFLOW_CLIENT_LIMITS, WORKFLOW_ICON_NAMES, type WorkflowIconName } from '@terminay/client-core'
import { Banner, Button, Choice, EmptyState, Field, Form, type Option, Row, Section } from '@terminay/design-system'
import { FileText, GripVertical, X } from 'lucide-react'
import { type DragEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { SharedMacroLibraryPane } from '../../shared/SharedMacroLibraryPane'
import { type SettingsCategoryParts, SettingsDiscardButton, SettingsListColumn, useSettingsShellNavigation } from '../../shared/SharedSettingsRouteBody'
import { analyzeStages, unimpliedDependencies } from '../../workspace/workflows/workflowGraph'
import { WorkflowIcon } from '../../workspace/workflows/workflowIcons'
import type { WorkflowEditor } from '../workflows/useWorkflowEditor'
import { type DraftTemplate, formatKiB, launchPreview, serializedSize, templateSearchText } from '../workflows/workflowLibraryModel'
import { groupKey, type Outline, outlineKeys, trackOf } from '../workflows/workflowOutlineModel'
import '../macros/MacrosCategory.css'
import '../workflows/WorkflowsCategory.css'
import { NewCategoryField } from './NewCategoryField'

const NEW_CATEGORY = '\u0000new'
const WORKFLOW_NOUN = Object.freeze({ one: 'workflow', many: 'workflows', title: 'Workflows' })
const STEP_DRAG_TYPE = 'application/x-terminay-workflow-step'

/** Why the selected server's workflows cannot be edited, or undefined when they can. */
export type WorkflowsUnavailable = 'disconnected' | 'incompatible'

type LibraryProps = Parameters<typeof SharedMacroLibraryPane>[0]

function WorkflowLibraryColumn({ onSelect, onCreate, ...props }: LibraryProps) {
  const { showDetail } = useSettingsShellNavigation()
  return (
    <SharedMacroLibraryPane
      {...props}
      onSelect={(id) => {
        onSelect(id)
        showDetail()
      }}
      onCreate={(category) => {
        onCreate(category)
        showDetail()
      }}
    />
  )
}

function NewWorkflowButton({ disabled, onCreate }: Readonly<{ disabled: boolean; onCreate: () => void }>) {
  const { showDetail } = useSettingsShellNavigation()
  return (
    <Button
      off={disabled}
      onClick={() => {
        onCreate()
        showDetail()
      }}
    >
      New workflow
    </Button>
  )
}

/** One template as the library lists it: its step count beside its name. */
export function workflowListItems(editor: Pick<WorkflowEditor, 'draft' | 'unsavedIds'>) {
  return editor.draft.templates.map((template) => ({
    id: template.id,
    title: `${template.name || 'Untitled'} · ${template.steps.length} ${template.steps.length === 1 ? 'step' : 'steps'}`,
    category: template.category,
    isUnsaved: editor.unsavedIds.has(template.id),
    searchText: `${template.name}\n${templateSearchText(template)}`,
  }))
}

/**
 * The Workflows category of Settings: the selected server's templates as its
 * list, and the opened template in its place. The change set lives
 * in the editor the caller owns.
 */
export function WorkflowsCategory({
  editor,
  unavailable,
  render,
}: Readonly<{
  editor: WorkflowEditor
  unavailable?: WorkflowsUnavailable
  render: (parts: SettingsCategoryParts) => ReactNode
}>) {
  const { draft, loadError, isReady, isSaving, isDirty, errorText, saveState, filter, setFilter, selected, selectedId, focusNameFor } = editor
  const [isNamingCategory, setIsNamingCategory] = useState(false)
  const nameInput = useRef<HTMLInputElement | null>(null)

  useLayoutEffect(() => {
    if (selectedId === null || focusNameFor.current !== selectedId) return
    focusNameFor.current = null
    nameInput.current?.focus()
    nameInput.current?.select()
  }, [focusNameFor, selectedId])

  const select = (id: string) => {
    editor.select(id)
    setIsNamingCategory(false)
  }

  const errors = (
    <>
      {loadError ? <Banner role="alert" title="Workflows could not be loaded" detail={loadError.message} /> : null}
      {errorText ? (
        <Banner role="alert" title="Not saved" detail={errorText} data={{ 'data-macro-save-error': '' }} />
      ) : null}
    </>
  )

  const list = (
    <SettingsListColumn title="Workflows">
      {errors}
      {unavailable === undefined ? (
        <WorkflowLibraryColumn
          embedded
          noun={WORKFLOW_NOUN}
          activeMacroId={selectedId}
          canManageCategories
          categories={draft.categories}
          filter={filter}
          isLoading={!isReady}
          macros={workflowListItems(editor)}
          onCreate={editor.addTemplate}
          onCreateCategory={editor.createCategory}
          onFilterChange={setFilter}
          onMoveMacro={editor.moveTemplate}
          onRemoveCategory={editor.removeCategory}
          onRenameCategory={editor.renameCategory}
          onReorderCategories={editor.reorderCategories}
          onReorder={editor.reorderTemplates}
          onSelect={select}
        />
      ) : null}
    </SettingsListColumn>
  )

  const saveControls =
    unavailable === undefined ? (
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
        <SettingsDiscardButton
          off={!isDirty || isSaving}
          onDiscard={editor.discard}
          openItemGoes={selectedId !== null && selectedId !== undefined && !editor.isSaved(selectedId)}
        />
      </>
    ) : undefined

  const detail =
    unavailable !== undefined ? (
      <Banner
        title={unavailable === 'incompatible' ? 'This server does not support workflows' : 'Not connected'}
        detail={
          unavailable === 'incompatible'
            ? 'Update Terminay on the selected server to manage its workflows here.'
            : 'Workflows appear once the selected server is connected.'
        }
      />
    ) : (
      <>
        {errors}
        {selected === null ? (
          <Section title="Workflows">
            <Form card label="Workflows">
              <EmptyState
                text={
                  draft.templates.length === 0
                    ? 'No workflows yet. Create one with New workflow. Launch it on a terminal from the Command bar.'
                    : 'No workflow is selected. Choose one from the list, or create a new one.'
                }
              />
            </Form>
          </Section>
        ) : (
          <fieldset className="workflow-editor-fieldset" disabled={isSaving}>
            <TemplateDetail
              editor={editor}
              template={selected}
              nameInput={nameInput}
              isNamingCategory={isNamingCategory}
              setIsNamingCategory={setIsNamingCategory}
            />
          </fieldset>
        )}
      </>
    )

  // Nothing to list: one empty state is the whole section (rule 42). A server
  // that cannot show its workflows says so instead, as a page.
  const empty =
    unavailable === undefined && isReady && draft.templates.length === 0 && draft.categories.length === 0 ? (
      <>
        {errors}
        <Form card label="Workflows">
          <EmptyState text="No workflows yet. Create one with New workflow, then launch it on a terminal from the Command bar." />
        </Form>
      </>
    ) : unavailable !== undefined ? (
      detail
    ) : undefined

  return render({
    list,
    ...(unavailable === undefined
      ? {
          // Reordering and categories change the list itself, so unsaved
          // changes can be saved or discarded from it too.
          listActions: (
            <>
              {isDirty ? saveControls : null}
              <NewWorkflowButton disabled={!isReady} onCreate={() => editor.addTemplate('')} />
            </>
          ),
        }
      : {}),
    ...(empty === undefined ? {} : { empty }),
    detail,
    detailTitle: selected?.name || 'Workflows',
    ...(saveControls === undefined ? {} : { detailActions: saveControls }),
    ...(unavailable === undefined && isReady ? { itemOpen: selected !== null } : {}),
  })
}

function TemplateDetail({
  editor,
  template,
  nameInput,
  isNamingCategory,
  setIsNamingCategory,
}: Readonly<{
  editor: WorkflowEditor
  template: DraftTemplate
  nameInput: React.RefObject<HTMLInputElement | null>
  isNamingCategory: boolean
  setIsNamingCategory: (naming: boolean) => void
}>) {
  const { draft, updateTemplate } = editor
  const set = (patch: Partial<DraftTemplate>) => updateTemplate(template.id, (current) => ({ ...current, ...patch }))
  const category = draft.categories.includes(template.category) ? template.category : ''
  const size = serializedSize(template)
  const oversized = size > WORKFLOW_CLIENT_LIMITS.maxSerializedBytes
  const commitCategory = (value: string) => {
    setIsNamingCategory(false)
    editor.assignNewCategory(value)
  }
  // Asked without the hook, so the editor also draws where no provider is mounted.
  // No question: the workflow is only deleted on save, and Discard brings it back.
  // The deleted workflow was open, so the list shows again.
  const { showList } = useSettingsShellNavigation()
  const deleteTemplate = () => {
    editor.deleteSelected()
    showList()
  }

  return (
    <>
      <Section title="Workflow">
        <Form card label="Workflow">
          <Field
            label="Name"
            aria-label="Workflow name"
            inputRef={(element: HTMLInputElement | null) => {
              nameInput.current = element
            }}
            value={template.name}
            maxLength={WORKFLOW_CLIENT_LIMITS.maxNameChars}
            placeholder="Workflow name"
            onChange={(name) => set({ name })}
          />
          <Field
            label="Description"
            rows={2}
            value={template.description}
            placeholder="What this workflow is for…"
            onChange={(description) => set({ description })}
          />
          {isNamingCategory ? (
            <NewCategoryField onCommit={commitCategory} onCancel={() => setIsNamingCategory(false)} />
          ) : (
            <Choice
              label="Category"
              value={category}
              options={[
                ...draft.categories.map((name) => ({ value: name, label: name })),
                { value: '', label: 'No category' },
                { value: NEW_CATEGORY, label: 'New category…' },
              ]}
              onChange={(value) => {
                if (value === NEW_CATEGORY) setIsNamingCategory(true)
                else set({ category: value })
              }}
            />
          )}
        </Form>
      </Section>

      <Section title="Launch">
        <Form card label="Launch">
          <Field
            label="Opening prompt"
            rows={4}
            value={template.openingPrompt}
            placeholder="Brief the agent: what this run is for and anything it must know…"
            onChange={(openingPrompt) => set({ openingPrompt })}
            help="Typed after /goal when the workflow is launched."
          />
          <Row
            title="Launch text"
            detail="What is typed into the terminal."
            wrap
            value={
              <span className={oversized ? 'workflow-size--over' : undefined} data-testid="workflow-size">
                {formatKiB(size)} of 56 KiB
              </span>
            }
          />
          <div className="tds-card-part macro-card-part macro-card-part--flush">
            <pre className="workflow-launch-preview" title="Text typed into the terminal">
              {launchPreview(template.openingPrompt)}
            </pre>
          </div>
        </Form>
      </Section>

      <Section title="Steps">
        <Form card label="Steps">
          <div className="tds-card-part macro-card-part">
            <StepOutline editor={editor} template={template} />
          </div>
          <div className="tds-card-part macro-card-part macro-card-part--flush">
            <p className="tds-help macro-card-note">
              In order, except steps placed alongside each other, which run at the same time.
            </p>
          </div>
        </Form>
      </Section>

      <Section title="Manage">
        <Form card label="Manage">
          <Row
            title="Duplicate this workflow"
            detail="Makes a copy with the same prompt and steps."
            wrap
            action={<Button onClick={editor.duplicateSelected}>Duplicate</Button>}
          />
          <Row
            title="Delete this workflow"
            detail="It is deleted when you save. Until then, Discard brings it back."
            wrap
            action={
              <Button kind="danger" onClick={deleteTemplate}>
                Delete
              </Button>
            }
          />
        </Form>
      </Section>
    </>
  )
}

type OutlineEditorActions = Pick<
  WorkflowEditor,
  'addStep' | 'addStepThen' | 'addStepAlongside' | 'addStepTrack' | 'removeStep' | 'updateStep' | 'moveStep' | 'moveStepBefore'
>

/** Rows the prompt editor grows between as its text does. */
const PROMPT_MIN_ROWS = 3
const PROMPT_MAX_ROWS = 18

/**
 * A template's steps as an outline (ADR-0128), drawn as the vertical panel
 * draws a workflow: one row per step, and a bracket of tracks for steps that
 * run alongside each other. Each row shows the step's icon and title, with
 * "+ then", "+ alongside", its prompt and its removal at its end; opening a
 * step's prompt edits it over as many lines as it needs. Each bracket offers
 * "+ another track alongside", and the outline ends with "+ Add step at the
 * end". A step moves within its track by drag or Alt+Arrow on its handle; the
 * moved handle keeps focus.
 */
export function StepOutline({ editor, template }: Readonly<{ editor: OutlineEditorActions; template: DraftTemplate }>) {
  const handles = useRef(new Map<string, HTMLButtonElement>())
  const titles = useRef(new Map<string, HTMLInputElement>())
  const refocus = useRef<{ key: string; on: 'handle' | 'title' } | null>(null)
  const known = useRef(new Set(template.steps.map((step) => step.key)))
  const [open, setOpen] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [drop, setDrop] = useState<{ key: string; before: string | null } | null>(null)

  // A step just added opens, with its title focused, ready to be named.
  useLayoutEffect(() => {
    const fresh = template.steps.filter((step) => !known.current.has(step.key))
    known.current = new Set(template.steps.map((step) => step.key))
    if (fresh.length === 1 && fresh[0] !== undefined) {
      setOpen(fresh[0].key)
      refocus.current = { key: fresh[0].key, on: 'title' }
    }
  }, [template.steps])

  // Moving a step moves its row's element, which can drop the focus; give it back.
  useLayoutEffect(() => {
    const target = refocus.current
    if (target === null) return
    refocus.current = null
    const element = (target.on === 'handle' ? handles : titles).current.get(target.key)
    if (element !== undefined && element !== document.activeElement) element.focus()
  })

  const byKey = new Map(template.steps.map((step) => [step.key, step]))
  const numberOf = (key: string) => template.steps.findIndex((step) => step.key === key) + 1
  const full = template.steps.length >= WORKFLOW_CLIENT_LIMITS.maxSteps
  // Dependencies the outline cannot show, while they are still the stored ones.
  const analysis = template.shapeChanged
    ? undefined
    : analyzeStages(template.steps.map((step) => ({ id: step.key, after: step.after })))
  const unshown = (key: string) =>
    analysis === undefined
      ? []
      : unimpliedDependencies(analysis, key).flatMap((id) => {
          const title = byKey.get(id)?.title
          return title === undefined ? [] : [title]
        })
  const anyUnshown = template.steps.some((step) => unshown(step.key).length > 0)

  const finishDrag = () => {
    setDragging(null)
    setDrop(null)
  }
  const onDrop = (event: DragEvent<HTMLElement>) => {
    const key = event.dataTransfer.getData(STEP_DRAG_TYPE) || dragging
    const target = drop
    finishDrag()
    if (!key || target === null) return
    event.preventDefault()
    editor.moveStepBefore(template.id, key, target.before)
  }

  const renderItems = (items: Outline): ReactNode[] =>
    items.map((item, position) => {
      if (typeof item !== 'string') {
        const first = groupKey(item)
        return (
          <li key={`group:${first}`} className="workflow-outline-group" data-outline-group={first}>
            <div className="workflow-outline-bracket">
              {item.tracks.map((track, index) => (
                <ol key={outlineKeys(track)[0] ?? index} className="workflow-outline-track">
                  {renderItems(track)}
                </ol>
              ))}
            </div>
            <button
              type="button"
              className="workflow-outline-link"
              disabled={full}
              onClick={() => editor.addStepTrack(template.id, first)}
            >
              + another track alongside
            </button>
          </li>
        )
      }
      const step = byKey.get(item)
      if (step === undefined) return null
      const number = numberOf(item)
      const after = unshown(item)
      const next = items[position + 1]
      const isOpen = open === step.key
      const isDropTarget = drop !== null && drop.before === item
      const sameTrack = (key: string | null) => key !== null && trackOf(template.outline, key).includes(item)
      const promptId = `workflow-step-prompt-${template.id}-${step.key}`
      const promptRows = Math.min(PROMPT_MAX_ROWS, Math.max(PROMPT_MIN_ROWS, step.prompt.split('\n').length + 1))
      const firstLine = step.prompt.trim().split('\n')[0] ?? ''
      return (
        <li
          key={step.key}
          className={`workflow-step-row${isOpen ? ' workflow-step-row--open' : ''}${isDropTarget ? ' workflow-step-row--drop' : ''}`}
          data-step-key={step.key}
          onDragOver={(event) => {
            if (!sameTrack(dragging)) return
            event.preventDefault()
            const box = event.currentTarget.getBoundingClientRect()
            const below = event.clientY > box.top + box.height / 2
            setDrop({
              key: item,
              before: below ? (typeof next === 'string' ? next : next === undefined ? null : groupKey(next)) : item,
            })
          }}
          onDrop={onDrop}
        >
          <div className="workflow-outline-row">
            <button
              type="button"
              className="workflow-step-handle"
              ref={(element) => {
                if (element === null) handles.current.delete(step.key)
                else handles.current.set(step.key, element)
              }}
              draggable
              aria-label={`Move step ${number}`}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              aria-describedby="workflow-step-reorder-help"
              onDragStart={(event) => {
                event.dataTransfer.setData(STEP_DRAG_TYPE, step.key)
                event.dataTransfer.effectAllowed = 'move'
                setDragging(step.key)
              }}
              onDragEnd={finishDrag}
              onKeyDown={(event) => {
                if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
                event.preventDefault()
                refocus.current = { key: step.key, on: 'handle' }
                editor.moveStep(template.id, step.key, event.key === 'ArrowUp' ? -1 : 1)
              }}
            >
              <GripVertical size={14} aria-hidden="true" />
            </button>
            <IconPicker
              index={number - 1}
              value={step.icon}
              onChange={(icon) => editor.updateStep(template.id, step.key, { icon })}
            />
            <div className="workflow-outline-text">
              <input
                ref={(element) => {
                  if (element === null) titles.current.delete(step.key)
                  else titles.current.set(step.key, element)
                }}
                className="workflow-outline-title"
                type="text"
                aria-label={`Step ${number} title`}
                value={step.title}
                maxLength={WORKFLOW_CLIENT_LIMITS.maxTitleChars}
                onChange={(event) => editor.updateStep(template.id, step.key, { title: event.target.value })}
                placeholder="Step title"
              />
              {after.length === 0 ? null : <span className="workflow-outline-after">after {after.join(', ')}</span>}
              {isOpen || firstLine === '' ? null : (
                <button
                  type="button"
                  className="workflow-outline-excerpt"
                  tabIndex={-1}
                  aria-hidden="true"
                  onClick={() => setOpen(step.key)}
                >
                  {firstLine}
                </button>
              )}
            </div>
            <div className="workflow-outline-actions">
              <button
                type="button"
                className="workflow-outline-action"
                aria-label={`Add a step after step ${number}`}
                disabled={full}
                onClick={() => editor.addStepThen(template.id, step.key)}
              >
                + then
              </button>
              <button
                type="button"
                className="workflow-outline-action"
                aria-label={`Add a step alongside step ${number}`}
                disabled={full}
                onClick={() => editor.addStepAlongside(template.id, step.key)}
              >
                + alongside
              </button>
              <button
                type="button"
                className={`workflow-outline-icon-button${step.prompt.trim() === '' ? '' : ' workflow-outline-icon-button--filled'}`}
                aria-label={`Step ${number} prompt`}
                aria-expanded={isOpen}
                aria-controls={isOpen ? promptId : undefined}
                title={isOpen ? 'Close prompt' : 'Edit prompt'}
                onClick={() => setOpen(isOpen ? null : step.key)}
              >
                <FileText size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="workflow-outline-icon-button workflow-step-remove"
                aria-label={`Remove step ${number}`}
                title="Remove step"
                onClick={() => editor.removeStep(template.id, step.key)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
          {isOpen ? (
            <div className="workflow-outline-detail">
              <textarea
                id={promptId}
                className="tds-input workflow-outline-prompt"
                aria-label={`Step ${number} prompt text`}
                rows={promptRows}
                value={step.prompt}
                onChange={(event) => editor.updateStep(template.id, step.key, { prompt: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return
                  event.preventDefault()
                  setOpen(null)
                  titles.current.get(step.key)?.focus()
                }}
                placeholder="What the agent does in this step… (Markdown, any number of lines)"
              />
            </div>
          ) : null}
        </li>
      )
    })

  return (
    <div className="workflow-steps-editor">
      <p id="workflow-step-reorder-help" className="tds-sr">
        Press Alt and the up or down arrow to move this step within its track.
      </p>
      {anyUnshown ? (
        <p className="workflow-outline-notice" role="note">
          Some steps wait on steps the outline cannot show, marked “after”. Adding, removing or moving a step, or placing one
          alongside another, replaces them with what the outline shows.
        </p>
      ) : null}
      <ol className="workflow-step-rows workflow-outline">{renderItems(template.outline)}</ol>
      <Button className="workflow-outline-add-end" off={full} onClick={() => editor.addStep(template.id)}>
        + Add step at the end
      </Button>
    </div>
  )
}

/** No icon, then every icon with its drawing as the mark. */
export const WORKFLOW_ICON_OPTIONS: Option[] = [
  { value: '', label: 'No icon' },
  ...WORKFLOW_ICON_NAMES.map((name) => ({ value: name, label: name, mark: <WorkflowIcon name={name} /> })),
]

/** A step's icon: one of the fixed set, or none. The chosen icon is drawn in the choice's box. */
export function IconPicker({ index, value, onChange }: Readonly<{ index: number; value: WorkflowIconName | ''; onChange: (icon: WorkflowIconName | '') => void }>) {
  return (
    <span className="workflow-icon-picker" data-icon={value || 'none'}>
      <Choice
        bare="mark"
        label={`Step ${index + 1} icon`}
        value={value}
        options={WORKFLOW_ICON_OPTIONS}
        onChange={(next) => onChange(next as WorkflowIconName | '')}
      />
    </span>
  )
}
