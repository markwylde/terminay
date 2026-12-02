import {
  Banner,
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
  /** The list column of a collection category. Absent for a plain page. */
  readonly listColumn?: ReactNode
  /**
   * The heading of the detail. With a list column it names the selected item.
   * Without one it replaces the category's own name, for a page that belongs
   * to no category: what a search found, or why nothing can be shown.
   */
  readonly detailTitle?: ReactNode
  /** Controls drawn at the trailing end of a collection's detail header band. */
  readonly detailActions?: ReactNode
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
export const SETTINGS_LIST_WIDTH = 264
/** With the 72px rail, the 256px sidebar and the list, a 916px window still shows all of them. */
export const SETTINGS_DETAIL_MIN_WIDTH = 324
export const SETTINGS_RAIL_WIDTH = 72

/** What a narrow page shows: its categories, a collection's list, or a page. */
export type SettingsNarrowStage = 'sidebar' | 'list' | 'detail'

type SettingsShellNavigation = Readonly<{
  /** Called when a list item is chosen, so a narrow window moves to its detail. */
  showDetail: () => void
}>

const SettingsShellContext = createContext<SettingsShellNavigation>({ showDetail: () => {} })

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
  detailTitle,
  detailActions,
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
  const [collectionRef, collectionWidth] = useElementWidth()
  const [pageWide, setPageWide] = useState(false)
  const hasList = listColumn !== undefined
  // The rail keeps its own column while the page beside it still shows its sidebar.
  const railBeside = rail !== undefined && (width === null || width >= SETTINGS_RAIL_WIDTH + SETTINGS_PAGE_WIDE)
  const columns =
    hasList && (collectionWidth === null || collectionWidth >= SETTINGS_LIST_WIDTH + SETTINGS_DETAIL_MIN_WIDTH)
  const narrow = !pageWide || (hasList && !columns)
  const [ownStage, setOwnStage] = useState<SettingsNarrowStage>('detail')
  const stage = heldStage ?? ownStage
  const setStage = onStageChange ?? setOwnStage

  // A category without a list goes straight from the sidebar to its page, and
  // a page that shows its sidebar has no sidebar stage to be on.
  useEffect(() => {
    if (stage === 'list' && !hasList) setStage('detail')
    if (stage === 'sidebar' && pageWide) setStage(hasList ? 'list' : 'detail')
  }, [hasList, pageWide, stage, setStage])

  const navigation = useMemo<SettingsShellNavigation>(() => ({ showDetail: () => setStage('detail') }), [setStage])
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
  const page = hasList ? (
    <div className="settings-collection" ref={collectionRef}>
      <div className="settings-list-column" hidden={!columns && stage === 'detail'}>
        {listColumn}
      </div>
      <div className="settings-right-pane" hidden={!columns && stage !== 'detail'}>
        {columns || detailActions !== undefined ? (
          <header className="settings-column-header settings-detail-header">
            {columns ? <h2 className="settings-detail-title">{detailTitle}</h2> : null}
            {detailActions === undefined ? null : <div className="settings-detail-actions">{detailActions}</div>}
          </header>
        ) : null}
        <div className="settings-main">
          {banner}
          {scope}
          {body}
        </div>
      </div>
    </div>
  ) : (
    <>
      {banner}
      {scope}
      {body}
      {preview}
    </>
  )

  const insideItem = hasList && !columns && stage === 'detail'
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
      <span className="settings-status" role="status">
        {status}
      </span>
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
        data-settings-layout={narrow ? 'narrow' : hasList ? 'columns' : 'page'}
        data-settings-stage={narrow ? stage : undefined}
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

/** What a collection category hands the Settings shell to draw. */
export type SettingsCategoryParts = Readonly<{
  list: ReactNode
  detail: ReactNode
  detailTitle: ReactNode
  detailActions?: ReactNode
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

/** The header, toolbar and body of a collection category's list column. */
export function SettingsListColumn({
  title,
  action,
  toolbar,
  children,
}: Readonly<{ title: string; action?: ReactNode; toolbar?: ReactNode; children: ReactNode }>) {
  return (
    <section className="settings-list" aria-label={title}>
      <header className="settings-column-header settings-list-header">
        <h2 className="settings-list-title">{title}</h2>
        {action}
      </header>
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
