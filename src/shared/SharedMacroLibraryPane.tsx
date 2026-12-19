import { Actions, Button, EmptyState, Icon, MenuButton, Search } from '@terminay/design-system'
import { ChevronRight, GripVertical } from 'lucide-react'
import { useState, type DragEvent, type KeyboardEvent } from 'react'
import { groupMacroLibrary, moveCategory, stepCategory, type MacroLibraryEntry } from './macroLibraryGroups'
import './SharedMacroLibraryPane.css'

export type SharedMacroListItem = MacroLibraryEntry

/**
 * Returns a new order for one bounded keyboard reorder operation. Invalid
 * moves deliberately preserve the current order instead of emitting a host
 * mutation for a no-op.
 */
export function moveSharedMacro(
  macroIds: readonly string[],
  macroId: string,
  direction: -1 | 1,
): readonly string[] {
  const currentIndex = macroIds.indexOf(macroId)
  const nextIndex = currentIndex + direction
  if (currentIndex < 0 || nextIndex < 0 || nextIndex >= macroIds.length) return macroIds

  const next = [...macroIds]
  const [movedId] = next.splice(currentIndex, 1)
  next.splice(nextIndex, 0, movedId)
  return next
}

type DropTarget = Readonly<{ beforeMacroId: string } | { category: string }>

/** What a library lists, in its user-facing words. */
export type LibraryNoun = Readonly<{ one: string; many: string; title: string }>
const MACRO_NOUN: LibraryNoun = Object.freeze({ one: 'macro', many: 'macros', title: 'Macros' })

const MACRO_DRAG_TYPE = 'application/x-terminay-macro'
const CATEGORY_DRAG_TYPE = 'application/x-terminay-macro-category'

function MacroLibraryItem({ macro, isActive, isDropTarget, onMove, onSelect, onDragStart, onDragOverItem, onDropOnItem }: Readonly<{
  macro: SharedMacroListItem
  isActive: boolean
  isDropTarget: boolean
  onMove: (macroId: string, direction: -1 | 1) => void
  onSelect: (macroId: string) => void
  onDragStart: (event: DragEvent<HTMLElement>, macroId: string) => void
  onDragOverItem: (event: DragEvent<HTMLElement>, macroId: string) => void
  onDropOnItem: (event: DragEvent<HTMLElement>, macroId: string) => void
}>) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    onMove(macro.id, event.key === 'ArrowUp' ? -1 : 1)
  }
  return (
    <li
      className={`tds-row macro-nav-item${isActive ? ' macro-nav-item--active' : ''}${isDropTarget ? ' macro-nav-item--drop' : ''}`}
      data-selected={isActive ? '' : undefined}
      data-macro-id={macro.id}
      draggable
      onDragStart={(event) => onDragStart(event, macro.id)}
      onDragOver={(event) => onDragOverItem(event, macro.id)}
      onDrop={(event) => onDropOnItem(event, macro.id)}
    >
      <span className="tds-row-text">
        <button
          type="button"
          className="tds-row-title tds-row-press macro-nav-item-button"
          aria-current={isActive ? 'true' : undefined}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          aria-describedby="shared-macro-reorder-help"
          onClick={() => onSelect(macro.id)}
          onKeyDown={onKeyDown}
        >
          <span className="macro-nav-item-title">{macro.title || 'Untitled'}</span>
          {macro.isUnsaved ? <span className="macro-nav-item-unsaved" role="img" aria-label="Unsaved changes" title="Unsaved changes" /> : null}
        </button>
      </span>
      {/* Each row opens a page in place of the list (rule 8). */}
      <Icon of={ChevronRight} className="tds-end-next" />
    </li>
  )
}

/** Host-neutral macro library chrome: filter, categories, and the grouped list. Editing, execution, and persistence stay with the host route. */
export function SharedMacroLibraryPane({
  activeMacroId,
  canManageCategories,
  categories,
  filter,
  isLoading,
  macros,
  onCreate,
  onCreateCategory,
  onFilterChange,
  onMoveMacro,
  onRemoveCategory,
  onRenameCategory,
  onReorder,
  onReorderCategories,
  onSelect,
  embedded = false,
  noun = MACRO_NOUN,
}: Readonly<{
  activeMacroId: string | null
  /** False against a server that does not store categories; the list is then flat. */
  canManageCategories: boolean
  categories: readonly string[]
  filter: string
  /** True until the server's macros can be edited: nothing may be created before then. */
  isLoading: boolean
  macros: readonly SharedMacroListItem[]
  onCreate: (category: string) => void
  /** Creates a category and returns its name so it can be named in place. */
  onCreateCategory: () => string
  onFilterChange: (filter: string) => void
  onMoveMacro: (macroId: string, target: DropTarget) => void
  onRemoveCategory: (category: string) => void
  /** Returns false when the name is empty or already taken. */
  onRenameCategory: (category: string, name: string) => boolean
  onReorder: (orderedMacroIds: readonly string[]) => void
  /** The new category order, which is also the order the Command Bar lists them in. */
  onReorderCategories: (orderedCategories: readonly string[]) => void
  onSelect: (macroId: string) => void
  /** Drawn inside a Settings list column, which owns the title and the New macro action. */
  embedded?: boolean
  /** What the list holds, as its words say it; macros unless told otherwise. */
  noun?: LibraryNoun
}>) {
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const groups = groupMacroLibrary(macros, canManageCategories ? categories : [], filter)

  /** Alt+Arrow moves a macro among the macros of its own category. */
  const moveMacro = (macroId: string, direction: -1 | 1) => {
    const group = groups.find((candidate) => candidate.macros.some((macro) => macro.id === macroId))
    if (group === undefined) return
    const groupIds = group.macros.map((macro) => macro.id)
    const movedIds = moveSharedMacro(groupIds, macroId, direction)
    if (movedIds === groupIds) return
    const queue = [...movedIds]
    const members = new Set(groupIds)
    const nextIds = macros.map((macro) => (members.has(macro.id) ? (queue.shift() as string) : macro.id))
    if (nextIds.every((id, index) => id === macros[index]?.id)) return
    onReorder(nextIds)
  }

  const startRename = (category: string) => {
    setRenaming(category)
    setRenameText(category)
  }

  const commitRename = () => {
    if (renaming === null) return
    onRenameCategory(renaming, renameText)
    setRenaming(null)
  }

  const isMacroDrag = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes(MACRO_DRAG_TYPE)

  const onDragStart = (event: DragEvent<HTMLElement>, macroId: string) => {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(MACRO_DRAG_TYPE, macroId)
  }

  const onDragOverTarget = (event: DragEvent<HTMLElement>, key: string) => {
    if (!isMacroDrag(event)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setDropTarget(key)
  }

  const onDropOnTarget = (event: DragEvent<HTMLElement>, target: DropTarget) => {
    if (!isMacroDrag(event)) return
    event.preventDefault()
    event.stopPropagation()
    setDropTarget(null)
    const macroId = event.dataTransfer.getData(MACRO_DRAG_TYPE)
    if (macroId.length === 0 || ('beforeMacroId' in target && target.beforeMacroId === macroId)) return
    onMoveMacro(macroId, target)
  }

  const isCategoryDrag = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes(CATEGORY_DRAG_TYPE)

  const onCategoryDragStart = (event: DragEvent<HTMLElement>, category: string) => {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(CATEGORY_DRAG_TYPE, category)
  }

  /** A category lands above the group it is dropped on the top half of, and below one it is dropped on the bottom half of. */
  const categoryDropPosition = (event: DragEvent<HTMLElement>): 'before' | 'after' => {
    const bounds = event.currentTarget.getBoundingClientRect()
    return event.clientY > bounds.top + bounds.height / 2 ? 'after' : 'before'
  }

  const onCategoryDragOverGroup = (event: DragEvent<HTMLElement>, category: string) => {
    if (!isCategoryDrag(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    // Macros without a category are always listed last, so a category can only go above them.
    setDropTarget(`category-${category === '' ? 'before' : categoryDropPosition(event)}:${category}`)
  }

  const onCategoryDropOnGroup = (event: DragEvent<HTMLElement>, category: string) => {
    if (!isCategoryDrag(event)) return
    event.preventDefault()
    setDropTarget(null)
    const dragged = event.dataTransfer.getData(CATEGORY_DRAG_TYPE)
    if (dragged.length === 0 || dragged === category) return
    const last = categories[categories.length - 1]
    const next =
      category === ''
        ? last === undefined ? [...categories] : moveCategory(categories, dragged, last, 'after')
        : moveCategory(categories, dragged, category, categoryDropPosition(event))
    if (next.some((name, index) => name !== categories[index])) onReorderCategories(next)
  }

  const onCategoryHandleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, category: string) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    const next = stepCategory(categories, category, event.key === 'ArrowUp' ? -1 : 1)
    if (next.some((name, index) => name !== categories[index])) onReorderCategories(next)
  }

  return (
    <section
      className={`macro-library${embedded ? ' macro-library--embedded' : ''}`}
      data-shared-route-body="macro-library"
    >
      {embedded ? null : <h2 className="tds-sec">{noun.title}</h2>}
      <Search label={`Filter ${noun.many}`} value={filter} onChange={onFilterChange} />
      <p id="shared-macro-reorder-help" className="tds-sr">
        Drag a {noun.one} to reorder it or to move it to another category, or use Alt+Up Arrow and Alt+Down Arrow on a {noun.one}.
        Drag a category by its handle to reorder it, or use Alt+Up Arrow and Alt+Down Arrow on the handle.
      </p>
      <div
        className="macro-library-list"
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null)
        }}
        onDragEnd={() => setDropTarget(null)}
      >
        {groups.map((group) => {
          const key = `category:${group.category}`
          const showHeader = canManageCategories || group.category !== ''
          const isNamed = group.category !== ''
          const categoryDrop =
            dropTarget === `category-before:${group.category}`
              ? ' macro-library-group--drop-before'
              : dropTarget === `category-after:${group.category}`
                ? ' macro-library-group--drop-after'
                : ''
          return (
            <div
              key={key}
              className={`macro-library-group${categoryDrop}`}
              data-macro-category={group.category}
              onDragOver={(event) => onCategoryDragOverGroup(event, group.category)}
              onDrop={(event) => onCategoryDropOnGroup(event, group.category)}
            >
              {showHeader ? (
                <div
                  className={`macro-library-category${dropTarget === key ? ' macro-library-category--drop' : ''}`}
                  draggable={isNamed && renaming !== group.category}
                  onDragStart={(event) => onCategoryDragStart(event, group.category)}
                  onDragOver={(event) => onDragOverTarget(event, key)}
                  onDrop={(event) => onDropOnTarget(event, { category: group.category })}
                >
                  {group.category !== '' && renaming === group.category ? (
                    <input
                      autoFocus
                      className="tds-input macro-library-category-input"
                      aria-label="Category name"
                      value={renameText}
                      maxLength={64}
                      onFocus={(event) => event.currentTarget.select()}
                      onChange={(event) => setRenameText(event.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          commitRename()
                        } else if (event.key === 'Escape') {
                          event.preventDefault()
                          event.stopPropagation()
                          setRenaming(null)
                        }
                      }}
                    />
                  ) : (
                    <>
                      {isNamed ? (
                        <button
                          type="button"
                          className="macro-library-category-handle"
                          aria-label={`Reorder category ${group.category}`}
                          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                          aria-describedby="shared-macro-reorder-help"
                          title="Drag to reorder"
                          onKeyDown={(event) => onCategoryHandleKeyDown(event, group.category)}
                        >
                          <GripVertical size={14} aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="macro-library-category-handle" aria-hidden="true" />
                      )}
                      <span
                        className="macro-library-category-name"
                        title={group.category === '' ? undefined : 'Double-click to rename'}
                        onDoubleClick={() => {
                          if (group.category !== '') startRename(group.category)
                        }}
                      >
                        {group.category === '' ? 'No category' : group.category}
                      </span>
                      {/* The count stays put; More takes no room it did not already have. */}
                      <span className="macro-library-category-trailing">
                        <span className="macro-library-category-count">{group.macros.length}</span>
                        {isNamed ? (
                          <MenuButton
                            icon="more"
                            label={`${group.category} category`}
                            items={[
                              { id: 'new', label: `New ${noun.one}`, onSelect: () => onCreate(group.category) },
                              { id: 'rename', label: 'Rename', onSelect: () => startRename(group.category) },
                              {
                                id: 'remove',
                                label: 'Remove category',
                                detail: `Its ${noun.many} are kept.`,
                                line: true,
                                onSelect: () => onRemoveCategory(group.category),
                              },
                            ]}
                          />
                        ) : null}
                      </span>
                    </>
                  )}
                </div>
              ) : null}
              {group.macros.length === 0 ? (
                <div
                  className={`macro-library-empty-category${dropTarget === key ? ' macro-library-category--drop' : ''}`}
                  onDragOver={(event) => onDragOverTarget(event, key)}
                  onDrop={(event) => onDropOnTarget(event, { category: group.category })}
                >
                  Empty. Drag a {noun.one} here.
                </div>
              ) : (
                <ul className="macro-library-items">
                  {group.macros.map((macro) => (
                    <MacroLibraryItem
                      key={macro.id}
                      macro={macro}
                      isActive={macro.id === activeMacroId}
                      isDropTarget={dropTarget === `macro:${macro.id}`}
                      onMove={moveMacro}
                      onSelect={onSelect}
                      onDragStart={onDragStart}
                      onDragOverItem={(event, macroId) => onDragOverTarget(event, `macro:${macroId}`)}
                      onDropOnItem={(event, macroId) => onDropOnTarget(event, { beforeMacroId: macroId })}
                    />
                  ))}
                </ul>
              )}
            </div>
          )
        })}
        {!isLoading && macros.length === 0 ? <EmptyState text={`No ${noun.many} yet.`} /> : null}
        {!isLoading && macros.length > 0 && groups.every((group) => group.macros.length === 0) && filter.trim().length > 0 ? (
          <EmptyState text={`No ${noun.one} matches “${filter.trim()}”.`} />
        ) : null}
      </div>
      {embedded && !canManageCategories ? null : (
        <Actions>
          {embedded ? null : (
            <Button
              off={isLoading}
              // A new macro starts beside the one being edited.
              onClick={() => onCreate(macros.find((macro) => macro.id === activeMacroId)?.category ?? '')}
            >
              New {noun.one}
            </Button>
          )}
          {canManageCategories ? (
            <Button
              off={isLoading}
              onClick={() => {
                onFilterChange('')
                startRename(onCreateCategory())
              }}
            >
              New category
            </Button>
          ) : null}
        </Actions>
      )}
    </section>
  )
}
