import {
  Banner,
  Button,
  MenuButton,
  type Place,
  Row,
  Search,
  SidebarPage,
  StatusDot,
  type StatusName,
  Text,
  usePageWide,
} from '@terminay/design-system'
import { useInPageWindowPage } from './inPageWindow/pageContext.ts'
import {
  createContext,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

export interface SharedSettingsRouteCategory {
  readonly id: string
  readonly label: string
  /** The mark beside its name in the list of categories. */
  readonly icon?: ReactNode
  /** Number of items in a collection category, shown beside its name. */
  readonly count?: number
}

/** A labelled group of settings-route categories.
 *
 * Most settings surfaces use one unlabelled list. Management surfaces can use
 * sections when the categories represent different kinds of server-owned
 * resources (for example, providers and connections) without inventing a
 * second sidebar component.
 */
export interface SharedSettingsRouteCategorySection {
  readonly id: string
  readonly label: string
  readonly categories: readonly SharedSettingsRouteCategory[]
}

export interface SharedSettingsRouteBodyProps {
  readonly title?: string
  /** One line under the title: what the place is (Settings places rail). */
  readonly subtitle?: string
  /** The places rail: beside the page when there is room, above the categories when not. */
  readonly rail?: ReactNode
  /** Where the shown page's settings are saved and who they reach. */
  readonly scopeLine?: string
  readonly query: string
  /** How many settings and items the query found. */
  readonly matchCount?: number
  readonly categories: readonly SharedSettingsRouteCategory[]
  readonly categorySections?: readonly SharedSettingsRouteCategorySection[]
  readonly activeCategoryId: string
  readonly status: string
  /** Why the last change was not saved. Shown under the page's header. */
  readonly problem?: string
  readonly onQueryChange: (query: string) => void
  readonly onCategorySelect: (categoryId: string) => void
  readonly onResetAll?: () => void
  /** The reset action's name. End it in an ellipsis when it asks first. */
  readonly resetLabel?: string
  readonly sidebarAction?: ReactNode
  /** The list of a collection category. Absent for a plain page. */
  readonly listColumn?: ReactNode
  /** A collection's add action, in the page header while its list is shown. */
  readonly listActions?: ReactNode
  /**
   * Shown as the whole section in place of a collection's list when it has
   * nothing to list (rule 42).
   */
  readonly listEmpty?: ReactNode
  /**
   * The heading of the detail. With a list it names the open item.
   * Without one it replaces the category's own name, for a page that belongs
   * to no category: what a search found, or why nothing can be shown.
   */
  readonly detailTitle?: ReactNode
  /** An open item's own controls, in the page header while it is shown. */
  readonly detailActions?: ReactNode
  /**
   * False when there is no item to show: the open item was deleted, discarded
   * or removed elsewhere. The list shows again instead of an empty item page.
   */
  readonly itemOpen?: boolean
  /** The page is built from design-system parts, which hold the edge themselves. */
  readonly ownEdge?: boolean
  readonly contentRef?: Ref<HTMLDivElement>
  readonly children: ReactNode
  /** Stays at the bottom of the page as it scrolls. */
  readonly preview?: ReactNode
  readonly modal?: ReactNode
  /**
   * Which column a narrow page shows, for a caller whose page remounts the
   * shell (each collection category draws it through its own parent), or
   * that opens on its categories. Left out, the shell keeps it, starting on
   * the open category.
   */
  readonly stage?: SettingsNarrowStage
  readonly onStageChange?: (stage: SettingsNarrowStage) => void
}

/** The page shows its sidebar from this width (the design system's wide page). */
export const SETTINGS_PAGE_WIDE = 600
export const SETTINGS_RAIL_WIDTH = 72

/**
 * What the page shows: its categories (a narrow page only), a collection's
 * list, or a page, which for a collection is the item opened from its list.
 */
export type SettingsNarrowStage = 'sidebar' | 'list' | 'detail'

type SettingsShellNavigation = Readonly<{
  /** Called when a list item is chosen or added: the item replaces the list (rule 22). */
  showDetail: () => void
  /** Called when the open item is gone (deleted, forgotten, cancelled): the list shows again. */
  showList: () => void
}>

const SettingsShellContext = createContext<SettingsShellNavigation>({ showDetail: () => {}, showList: () => {} })

export function useSettingsShellNavigation(): SettingsShellNavigation {
  return useContext(SettingsShellContext)
}

function useElementWidth(): [(element: HTMLElement | null) => void, number | null] {
  const [width, setWidth] = useState<number | null>(null)
  const observer = useRef<ResizeObserver | null>(null)
  const ref = useCallback((element: HTMLElement | null) => {
    observer.current?.disconnect()
    observer.current = null
    if (element === null) return
    setWidth(element.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    observer.current = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry !== undefined) setWidth(entry.contentRect.width)
    })
    observer.current.observe(element)
  }, [])
  return [ref, width]
}

/** Reports whether the page it sits in shows its sidebar. */
function PageWidth({ onChange }: Readonly<{ onChange: (wide: boolean) => void }>) {
  const wide = usePageWide()
  useLayoutEffect(() => onChange(wide), [onChange, wide])
  return null
}

/**
 * Host-neutral body chrome for the Settings shared route.
 *
 * The caller still owns settings data, commands, persistence, preview
 * implementation, and host permissions. This component owns only reusable
 * settings-route layout and navigation: the places rail beside a
 * design-system sidebar page of categories, and, for a collection category,
 * its list column beside its detail pane.
 */
export function SharedSettingsRouteBody({
  title = 'Settings',
  subtitle,
  rail,
  scopeLine,
  query,
  matchCount,
  categories,
  categorySections,
  activeCategoryId,
  status,
  problem,
  onQueryChange,
  onCategorySelect,
  onResetAll,
  resetLabel = 'Reset to defaults',
  sidebarAction,
  listColumn,
  listActions,
  listEmpty,
  detailTitle,
  detailActions,
  itemOpen,
  ownEdge,
  contentRef,
  children,
  preview,
  modal,
  stage: heldStage,
  onStageChange,
}: SharedSettingsRouteBodyProps) {
  // As the whole of a compact page, the categories' header carries the way out.
  const leave = useInPageWindowPage()
  const [shellRef, width] = useElementWidth()
  const [pageWide, setPageWide] = useState(false)
  const hasList = listColumn !== undefined
  // The rail keeps its own column while the page beside it still shows its sidebar.
  const railBeside = rail !== undefined && (width === null || width >= SETTINGS_RAIL_WIDTH + SETTINGS_PAGE_WIDE)
  const narrow = !pageWide
  const [ownStage, setOwnStage] = useState<SettingsNarrowStage>('list')
  const stage = heldStage ?? ownStage
  const setStage = onStageChange ?? setOwnStage

  // A page that shows its sidebar has no sidebar stage to be on. A category
  // without a list shows its page on the list stage too, so a collection
  // entered while its data is still on its way opens on its list.
  useEffect(() => {
    if (stage === 'sidebar' && pageWide) setStage('list')
  }, [pageWide, stage, setStage])
  // The open item is gone, however it went: show the list, not an empty page.
  // Only a change from open to gone counts: an item still loading, or one
  // named by a link and not yet chosen, is not gone.
  const wasItemOpen = useRef(itemOpen)
  useEffect(() => {
    const was = wasItemOpen.current
    if (itemOpen !== undefined) wasItemOpen.current = itemOpen
    if (hasList && stage === 'detail' && was === true && itemOpen === false) setStage('list')
  }, [hasList, itemOpen, stage, setStage])
  // The collection fills the pane under its header. A header with many
  // actions wraps on a phone, so the collection starts where the header ends.
  const collectionRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const collection = collectionRef.current
    const header = collection?.closest('.tds-pane')?.querySelector<HTMLElement>(':scope > .tds-header')
    if (collection == null || header == null || typeof ResizeObserver === 'undefined') return
    const place = () => collection.style.setProperty('top', `${header.offsetHeight}px`)
    place()
    const observer = new ResizeObserver(place)
    observer.observe(header)
    return () => observer.disconnect()
  })
  const shownStage: SettingsNarrowStage = !hasList && stage === 'list' ? 'detail' : stage

  const navigation = useMemo<SettingsShellNavigation>(
    () => ({ showDetail: () => setStage('detail'), showList: () => setStage('list') }),
    [setStage],
  )
  const selectPlace = useCallback(
    (categoryId: string | null) => {
      if (categoryId === null) {
        setStage('sidebar')
        return
      }
      setStage('list')
      onCategorySelect(categoryId)
    },
    [onCategorySelect, setStage],
  )

  const sections = categorySections ?? [{ id: 'default', label: '', categories }]
  const places: Place[] = sections.flatMap((section) =>
    section.categories.map((category) => ({
      id: category.id,
      label: category.label,
      ...(category.icon === undefined ? {} : { icon: category.icon }),
      ...(section.label === '' ? {} : { group: section.label }),
      ...(category.count === undefined ? {} : { count: category.count }),
      data: { 'data-settings-category': category.id },
    })),
  )
  const active = places.find((place) => place.id === activeCategoryId)

  const railSlot =
    rail === undefined ? null : (
      <div className="settings-rail-slot" data-settings-rail-beside={railBeside ? 'true' : undefined}>
        {rail}
      </div>
    )
  const tools = (
    <div data-settings-sidebar="">
      <PageWidth onChange={setPageWide} />
      {railBeside ? null : railSlot}
      {subtitle === undefined ? null : <Text>{subtitle}</Text>}
      {sidebarAction}
      <Search
        label={`Search ${title} settings`}
        hint="Search settings"
        value={query}
        onChange={onQueryChange}
        {...(matchCount === undefined ? {} : { count: matchCount })}
        data={{ 'data-settings-search': '' }}
      />
    </div>
  )

  const banner =
    problem === undefined ? null : (
      <Banner
        role="alert"
        title="Not saved"
        detail={problem}
        data={{ 'data-settings-problem': '' }}
      />
    )
  const scope =
    scopeLine === undefined ? null : (
      <Text>
        <p className="settings-scope-line" data-settings-scope-line="">
          {scopeLine}
        </p>
      </Text>
    )
  const body = (
    <div className={ownEdge ? 'settings-content settings-content--ruled' : 'settings-content'} ref={contentRef}>
      {children}
    </div>
  )
  // A collection shows one level at a time at every width: its list, or the
  // item opened from it, never both beside the sidebar (rules 10 and 22). An
  // empty collection is one empty state, with no list and no item (rule 42).
  const insideItem = hasList && stage === 'detail'
  const page = hasList ? (
    <div ref={collectionRef} className="settings-collection" data-settings-collection={insideItem ? 'item' : listEmpty === undefined ? 'list' : 'empty'}>
      {insideItem ? null : (
        <>
          {banner}
          {scope}
          {listEmpty === undefined ? (
            <div className="settings-list-column">{listColumn}</div>
          ) : (
            <div className="settings-main settings-collection-empty">{listEmpty}</div>
          )}
        </>
      )}
      {insideItem ? (
        <div className="settings-right-pane">
          <div className="settings-main">
            {banner}
            {scope}
            {body}
          </div>
        </div>
      ) : null}
    </div>
  ) : (
    <>
      {banner}
      {scope}
      {body}
      {preview}
    </>
  )

  const standsAlone = !hasList && (detailTitle !== undefined || active === undefined)
  // A phone on its list of categories. With no categories at all (connecting,
  // or a server that cannot answer) the page that says why shows instead; a
  // search that matches no category still keeps its field.
  const searching = query.trim() !== ''
  const atIndex = !pageWide && stage === 'sidebar' && (places.length > 0 || searching)
  // What a search found replaces the categories under the search field, which
  // keeps its place in the tree and so keeps focus.
  const resultsAtIndex = atIndex && standsAlone && searching
  const actions = (
    <>
      {/* First, so an empty status adds no gap at the header's end (rule 3). */}
      <span className="settings-status" role="status">
        {status}
      </span>
      {hasList ? (insideItem ? detailActions : listActions) : null}
      {onResetAll === undefined ? null : (
        <MenuButton
          icon="more"
          label={`${title} settings`}
          items={[{ id: 'reset', label: resetLabel, danger: true, onSelect: onResetAll }]}
          data={{ 'data-settings-more': '' }}
        />
      )}
    </>
  )

  return (
    <SettingsShellContext.Provider value={navigation}>
      <div
        ref={shellRef}
        className="settings-shell"
        data-shared-route-body="settings"
        data-settings-layout={narrow ? 'narrow' : 'page'}
        data-settings-stage={narrow || hasList ? shownStage : undefined}
        data-settings-rail={rail === undefined ? undefined : 'true'}
      >
        {railBeside ? railSlot : null}
        <div className="settings-shell-page">
          <SidebarPage
            title={title}
            places={resultsAtIndex ? [] : places}
            place={atIndex ? null : activeCategoryId}
            onPlace={selectPlace}
            search={
              <>
                {tools}
                {resultsAtIndex ? (
                  <div data-settings-index-results="">
                    {banner}
                    {body}
                  </div>
                ) : null}
              </>
            }
            actions={actions}
            {...(leave === null ? {} : { onLeave: { label: leave.label, onPress: leave.leave } })}
            {...(insideItem
              ? {
                  inside: {
                    title: <span className="settings-detail-title">{detailTitle}</span>,
                    onBack: () => setStage('list'),
                  },
                }
              : {})}
            {...(standsAlone
              ? {
                  instead: {
                    title: <span className="settings-detail-title">{detailTitle ?? title}</span>,
                    content: page,
                  },
                }
              : {})}
          >
            {() => page}
          </SidebarPage>
        </div>
      </div>
      {modal}
    </SettingsShellContext.Provider>
  )
}

/**
 * Discard for a collection's unsaved changes. An open item that was never
 * saved goes away with them, so the list shows again.
 */
export function SettingsDiscardButton({
  off,
  onDiscard,
  openItemGoes,
}: Readonly<{ off: boolean; onDiscard: () => void; openItemGoes: boolean }>) {
  const { showList } = useSettingsShellNavigation()
  return (
    <Button
      off={off}
      onClick={() => {
        onDiscard()
        if (openItemGoes) showList()
      }}
    >
      Discard
    </Button>
  )
}

/** What a collection category hands the Settings shell to draw. */
export type SettingsCategoryParts = Readonly<{
  list: ReactNode
  /** The add action, drawn in the page header while the list is shown. */
  listActions?: ReactNode
  /** One empty state for the whole section, when there is nothing to list. */
  empty?: ReactNode
  detail: ReactNode
  detailTitle: ReactNode
  /** The open item's controls, drawn in the page header while it is shown. */
  detailActions?: ReactNode
  /** False when there is no item to show, so the list shows instead. */
  itemOpen?: boolean
}>

export interface SettingsListItem {
  readonly id: string
  readonly label: string
  readonly status?: ReactNode
  /** A small state dot before the status line. */
  readonly tone?: 'ok' | 'warn' | 'off' | 'bad'
  /** Marks an item with unsaved changes. */
  readonly unsaved?: boolean
}

export interface SettingsListSection {
  readonly id: string
  readonly label: string
  readonly items: readonly SettingsListItem[]
  /** Quiet copy shown under the label when the section has no items. */
  readonly emptyNote?: ReactNode
}

/**
 * The toolbar and body of a collection category's list. The page header names
 * the category and holds its add action, so the list has no header of its own.
 */
export function SettingsListColumn({
  title,
  toolbar,
  children,
}: Readonly<{ title: string; toolbar?: ReactNode; children: ReactNode }>) {
  return (
    <section className="settings-list" aria-label={title}>
      {toolbar === undefined ? null : <div className="settings-list-toolbar">{toolbar}</div>}
      <div className="settings-list-body">{children}</div>
    </section>
  )
}

/** The dot a list item's tone draws. The words beside it say the state. */
const TONE_STATUS: Readonly<Record<NonNullable<SettingsListItem['tone']>, StatusName>> = {
  ok: 'done',
  warn: 'needs-you',
  off: 'idle',
  bad: 'failed',
}

/** Grouped rows of a collection category: a name and one status line each. */
export function SettingsListSections({
  sections,
  selectedId,
  onSelect,
  label,
}: Readonly<{
  sections: readonly SettingsListSection[]
  selectedId: string | undefined
  onSelect: (id: string) => void
  label: string
}>) {
  const { showDetail } = useSettingsShellNavigation()
  // One item with a dot gives every row the slot, so the names share a line.
  const marks = sections.some((section) => section.items.some((item) => item.tone !== undefined))
  return (
    <nav aria-label={label} className="settings-list-sections">
      {sections.map((section) => (
        <div key={section.id} className="settings-list-section">
          {section.label === '' ? null : <h3 className="tds-sec settings-list-section-title">{section.label}</h3>}
          {section.items.length === 0 && section.emptyNote !== undefined ? (
            <p className="tds-help settings-list-empty">{section.emptyNote}</p>
          ) : null}
          {section.items.map((item) => {
            const selected = item.id === selectedId
            return (
              <Row
                key={item.id}
                className={`settings-list-item${selected ? ' settings-list-item--active' : ''}`}
                selected={selected}
                {...(marks
                  ? { mark: item.tone === undefined ? null : <StatusDot status={TONE_STATUS[item.tone]} solid /> }
                  : {})}
                title={
                  <span className="settings-list-item-label">
                    {item.label}
                    {item.unsaved ? (
                      <span className="settings-list-item-unsaved">
                        <span className="sr-only">Unsaved changes</span>
                      </span>
                    ) : null}
                  </span>
                }
                {...(item.status === undefined
                  ? {}
                  : { detail: <span className="settings-list-item-status-text">{item.status}</span> })}
                end="next"
                onPress={() => {
                  onSelect(item.id)
                  showDetail()
                }}
              />
            )
          })}
        </div>
      ))}
    </nav>
  )
}
