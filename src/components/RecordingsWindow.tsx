import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Banner,
  Button,
  Form,
  formatAgo,
  formatDuration,
  formatFull,
  formatSize,
  MenuButton,
  Page,
  PageHeader,
  Row,
  Status,
  useConfirm,
  usePageWide,
} from '@terminay/design-system'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { Terminal } from '@xterm/xterm'
import {
  Check,
  ChevronDown,
  ExternalLink,
  Pause,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { buildTerminalOptions, defaultTerminalSettings, resolveTerminalTheme, themeForAppearance } from '../terminalSettings'
import { useResolvedAppearance } from '../shared/appearance'
import { useOptionalTerminalSettings } from '../hooks/useTerminalSettings'
import type { TerminalSettings, TerminalThemeSettings } from '../types/settings'
import type { TerminalRecordingListItem } from '../types/terminay'
import {
  advanceReplayCursor,
  buildReplayIndex,
  restoreReplayCursor,
  type ReplayCursor,
  type ReplayIndex,
} from '../recordingReplay'
import { useCompactHome } from '../workspace/compact/CompactHomeContext'
import { SharedRecordingsLibraryPane } from '../shared/SharedRecordingsLibraryPane'
import { staleNotice } from '../shared/staleContent'
import { type HeldRemoval, removeWithUndo, undoableRemovals } from '../shared/undoableRemovals'
import { UndoToast, useHeldRemovals } from '../shared/useUndoableRemovals'
import {
  recordingStatus,
  type RecordingsListError,
  type RecordingsServerChoice,
} from '../shared/SharedRecordingsLibraryPane'
import { SharedRecordingsRouteBody } from '../shared/SharedRecordingsRouteBody'
import type { RecordingListItem, RecordingsClient } from '@terminay/client-core'
import '../recordings.css'

type ElementSize = {
  height: number
  width: number
}

type ReplayScaleMode = 'actual' | 'custom' | 'fit'
type ReplayThemeMode = 'current' | 'recorded'

const MIN_SCALE = 0.01
const MAX_SCALE = 2
const TERMINAL_STAGE_BORDER_SIZE = 2
const ZOOM_PRESETS = [
  { label: 'Fit', value: 'fit' },
  { label: '50%', value: '50' },
  { label: '75%', value: '75' },
  { label: '100%', value: '100' },
  { label: '125%', value: '125' },
  { label: '150%', value: '150' },
  { label: '200%', value: '200' },
]

const PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2, 4]

function formatZoomScale(scale: number): string {
  return `${Math.round(scale * 100)}%`
}

function parseZoomValue(value: string): number | 'fit' | null {
  const trimmedValue = value.trim()
  if (trimmedValue.length === 0) {
    return null
  }

  if (/^fit$/i.test(trimmedValue)) {
    return 'fit'
  }

  if (/x$/i.test(trimmedValue)) {
    const multiplierValue = Number.parseFloat(trimmedValue.replace(/x$/i, ''))
    if (!Number.isFinite(multiplierValue) || multiplierValue <= 0) {
      return null
    }

    return Math.min(MAX_SCALE, Math.max(MIN_SCALE, multiplierValue))
  }

  const numericValue = Number.parseFloat(trimmedValue.replace(/%$/, ''))
  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return null
  }

  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, numericValue / 100))
}

function startTime(value: string | null): number | null {
  if (!value) {
    return null
  }
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? null : time
}

function recordingLength(ms: number | null): string {
  return typeof ms === 'number' ? formatDuration(Math.max(0, ms)) : 'Unknown'
}

function exitLabel(recording: TerminalRecordingListItem): string | null {
  if (recording.exitCode !== null) {
    return `exit ${recording.exitCode}`
  }
  return recording.signal === null ? null : `signal ${recording.signal}`
}

/** Only what is known: no "Unknown folder" or "exit unknown" filler. */
function replayDetail(recording: TerminalRecordingListItem): string {
  return [
    recording.cwdLabel,
    recording.durationMs === null ? null : recordingLength(recording.durationMs),
    recording.bytesWritten > 0 ? formatSize(recording.bytesWritten) : null,
    exitLabel(recording),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Each thing known about a recording, as a name and its value. */
function replayFacts(recording: TerminalRecordingListItem): readonly (readonly [string, string])[] {
  const started = startTime(recording.startedAt)
  const ended = startTime(recording.endedAt)
  const facts: (readonly [string, string | null])[] = [
    ['Started', started === null ? null : formatFull(started)],
    ['Ended', ended === null ? null : formatFull(ended)],
    ['Length', recording.durationMs === null ? null : recordingLength(recording.durationMs)],
    ['Size', recording.bytesWritten > 0 ? formatSize(recording.bytesWritten) : null],
    ['Project', recording.projectTitle],
    ['Folder', recording.cwdLabel],
    ['Shell', recording.shellName],
    ['Ended with', exitLabel(recording)],
    ['Typed input', recording.capturedInput ? 'Recorded' : 'Not recorded'],
  ]
  return facts.filter((fact): fact is readonly [string, string] => Boolean(fact[1]))
}

/** "Updated now" / "Updated 3m", as the Pull Requests page says it. */
function updatedAgo(loadedAt: number, now: number): string {
  return `Updated ${formatAgo(loadedAt, { now })}`
}

/** A place in the replay, counted in whole seconds so it does not jump ahead. */
function formatPlaybackTime(seconds: number): string {
  return formatDuration(Math.floor(Math.max(0, seconds)) * 1000)
}

function getRecordingDisplayTitle(recording: TerminalRecordingListItem): string {
  return recording.projectTitle ? `${recording.projectTitle} > ${recording.title}` : recording.title
}

function getRecordingTabColor(recording: TerminalRecordingListItem | null): string | undefined {
  if (!recording) {
    return undefined
  }
  const color = recording.color ?? recording.projectColor
  return typeof color === 'string' && color.length > 0 ? color : undefined
}

type ZoomOption = {
  label: string
  value: string
}

type ZoomChoiceProps = {
  disabled: boolean
  displayValue: string
  onChange: (value: string) => void
  onManualInputCommit: (value: string) => string
  options: ZoomOption[]
  value: string
}

/**
 * The replay's zoom: one of the presets, or any size typed in. The shared
 * `Choice` only picks from a list, so this box stays the replay's own.
 */
function ZoomChoice({
  disabled,
  displayValue,
  onChange,
  onManualInputCommit,
  options,
  value,
}: ZoomChoiceProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [draftValue, setDraftValue] = useState('')
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setDraftValue(displayValue)
  }, [displayValue])

  useEffect(() => {
    if (!isOpen) {
      return
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
        setDraftValue(displayValue)
      }
    }

    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [displayValue, isOpen])

  const commitManualValue = (nextValue = draftValue) => {
    setDraftValue(onManualInputCommit(nextValue))
    setIsOpen(false)
  }

  const selectValue = (nextValue: string) => {
    onChange(nextValue)
    const nextOption = options.find((option) => option.value === nextValue)
    setDraftValue(nextOption?.label ?? nextValue)
    setIsOpen(false)
  }

  return (
    <div
      className={`recordings-select${isOpen && !disabled ? ' recordings-select--open' : ''}`}
      ref={rootRef}
    >
      <div className="recordings-select-control">
        <span className="recordings-select-label" aria-hidden="true">Zoom</span>
        <input
          aria-label="Replay zoom"
          className="recordings-select-input"
          disabled={disabled}
          inputMode="decimal"
          onBlur={(event) => commitManualValue(event.currentTarget.value)}
          onChange={(event) => {
            setDraftValue(event.target.value)
            setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitManualValue(event.currentTarget.value)
            } else if (event.key === 'Escape') {
              setDraftValue(displayValue)
              setIsOpen(false)
              event.currentTarget.blur()
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              setIsOpen(true)
            }
          }}
          value={draftValue}
        />
        <button
          type="button"
          className="recordings-select-caret"
          aria-label="Zoom presets"
          aria-expanded={isOpen}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setIsOpen((current) => !current)}
        >
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>
      {isOpen && !disabled ? (
        <div className="recordings-select-menu" role="listbox" aria-label="Zoom presets">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className="recordings-select-option"
              role="option"
              aria-selected={option.value === value}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => selectValue(option.value)}
            >
              <span>{option.label}</span>
              {option.value === value ? <Check size={16} aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function buildReplayTerminalOptions(settings: TerminalSettings, theme: TerminalThemeSettings) {
  const options = buildTerminalOptions(settings)
  return {
    ...options,
    theme,
  }
}

type ReplayMouseEventCoordinates = {
  clientX: number
  clientY: number
}

type XtermMouseService = {
  getCoords: (
    event: ReplayMouseEventCoordinates,
    element: HTMLElement,
    colCount: number,
    rowCount: number,
    isSelection?: boolean,
  ) => [number, number] | undefined
  getMouseReportCoords?: (
    event: ReplayMouseEventCoordinates,
    element: HTMLElement,
  ) => { col: number; row: number; x: number; y: number } | undefined
}

// xterm 6.1 moved coordinate translation from `_mouseService` to
// `_mouseCoordsService`. This is private API, so a missing hook must degrade to
// unscaled mouse coordinates rather than abort opening the replay terminal.
type XtermTerminalWithMouseService = Terminal & {
  _core?: {
    _mouseCoordsService?: Partial<XtermMouseService>
  }
}

function scaleReplayMouseEvent(
  event: ReplayMouseEventCoordinates,
  element: HTMLElement,
  scale: number,
): ReplayMouseEventCoordinates {
  if (!Number.isFinite(scale) || Math.abs(scale - 1) < 0.001) {
    return event
  }

  const rect = element.getBoundingClientRect()
  return {
    clientX: rect.left + (event.clientX - rect.left) / scale,
    clientY: rect.top + (event.clientY - rect.top) / scale,
  }
}

function patchReplayTerminalMouseCoordinates(terminal: Terminal, getScale: () => number): () => void {
  const mouseService = (terminal as XtermTerminalWithMouseService)._core?._mouseCoordsService
  if (!mouseService || typeof mouseService.getCoords !== 'function') {
    return () => {}
  }

  const originalGetCoords = mouseService.getCoords.bind(mouseService)
  const originalGetMouseReportCoords = mouseService.getMouseReportCoords?.bind(mouseService)

  mouseService.getCoords = (event, element, colCount, rowCount, isSelection) =>
    originalGetCoords(scaleReplayMouseEvent(event, element, getScale()), element, colCount, rowCount, isSelection)

  if (originalGetMouseReportCoords) {
    mouseService.getMouseReportCoords = (event, element) =>
      originalGetMouseReportCoords(scaleReplayMouseEvent(event, element, getScale()), element)
  }

  return () => {
    mouseService.getCoords = originalGetCoords
    if (originalGetMouseReportCoords) {
      mouseService.getMouseReportCoords = originalGetMouseReportCoords
    }
  }
}

function readPixels(value: string): number {
  const pixels = Number.parseFloat(value)
  return Number.isFinite(pixels) ? pixels : 0
}

function measureReplayTerminal(root: HTMLElement): ElementSize {
  const rootStyle = window.getComputedStyle(root)
  const horizontalPadding = readPixels(rootStyle.paddingLeft) + readPixels(rootStyle.paddingRight)
  const verticalPadding = readPixels(rootStyle.paddingTop) + readPixels(rootStyle.paddingBottom)
  const screen = root.querySelector<HTMLElement>('.xterm-screen')
  const rows = root.querySelector<HTMLElement>('.xterm-rows')
  const canvases = Array.from(root.querySelectorAll<HTMLCanvasElement>('.xterm-screen canvas'))
  const canvasWidth = Math.max(
    0,
    ...canvases.map((canvas) => Math.max(canvas.offsetWidth, canvas.scrollWidth, readPixels(canvas.style.width))),
  )
  const canvasHeight = Math.max(
    0,
    ...canvases.map((canvas) => Math.max(canvas.offsetHeight, canvas.scrollHeight, readPixels(canvas.style.height))),
  )

  const contentWidth = Math.max(
    1,
    screen?.offsetWidth ?? 0,
    screen?.scrollWidth ?? 0,
    readPixels(screen?.style.width ?? ''),
    rows?.offsetWidth ?? 0,
    rows?.scrollWidth ?? 0,
    canvasWidth,
  )
  const contentHeight = Math.max(
    1,
    screen?.offsetHeight ?? 0,
    screen?.scrollHeight ?? 0,
    readPixels(screen?.style.height ?? ''),
    rows?.offsetHeight ?? 0,
    rows?.scrollHeight ?? 0,
    canvasHeight,
  )

  return {
    height: Math.ceil(contentHeight + verticalPadding),
    width: Math.ceil(contentWidth + horizontalPadding),
  }
}

/** Project the selected server's validated recording DTO into the existing
 * timeline presentation model. Host paths and host-only presentation metadata
 * are deliberately absent from the canonical protocol. */
function toRecordingMetadata(item: RecordingListItem): TerminalRecordingListItem {
  return {
    version: 2,
    bytesWritten: item.bytesWritten,
    castAvailable: item.castAvailable,
    capturedInput: item.capturedInput,
    color: item.color,
    cols: 80,
    cwdLabel: item.cwdLabel,
    durationMs: item.durationMs,
    endedAt: item.endedAt,
    errorMessage: item.errorMessage,
    eventCount: item.eventCount,
    exitCode: item.exitCode,
    inputPolicy: item.inputPolicy,
    projectColor: item.color,
    projectEmoji: item.emoji,
    projectId: item.projectId,
    projectTitle: item.projectName,
    recordingId: item.recordingId,
    recordingState: item.recordingState,
    rows: 24,
    sensitiveInputPolicy: item.sensitiveInputPolicy,
    sessionId: item.sessionId,
    shellName: item.shellName,
    signal: item.signal,
    startedAt: item.startedAt,
    theme: null,
    title: item.title,
  }
}

class RecordingsRouteErrorBoundary extends Component<
  { readonly children: ReactNode },
  { readonly error: Error | null }
> {
  state: { readonly error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { readonly error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Recordings window failed', error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.error === null) return this.props.children
    return <Banner role="alert" title="This part of the replay could not be shown" detail={this.state.error.message} />
  }
}

export function RecordingsWindow({ client }: { readonly client: RecordingsClient }) {
  return <RecordingsWindowContent client={client} />
}

/** What is asked before a recording is deleted (rule 31). */
function deleteRecordingQuestion(recording: TerminalRecordingListItem | undefined) {
  return {
    title: recording === undefined ? 'Delete this recording?' : `Delete ${getRecordingDisplayTitle(recording)}?`,
    body: 'The recording is permanently removed. This cannot be undone.',
    verb: 'Delete',
  }
}

/** The most the server lists at once. */
const RECORDINGS_PAGE_SIZE = 200
const SEARCH_SETTLE_MS = 250

/** Whether a recording comes after another in the server's order: newest first, then by id. */
function isOlderThan(recording: TerminalRecordingListItem, than: TerminalRecordingListItem): boolean {
  const left = Date.parse(recording.startedAt ?? '')
  const right = Date.parse(than.startedAt ?? '')
  if (left !== right) return left < right
  return recording.recordingId > than.recordingId
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [value, delayMs])
  return settled
}

/** A recording's removal, for the list that offers Undo (rule 32). */
function recordingRemoval(
  client: RecordingsClient,
  undoScope: string | undefined,
  recordingId: string,
  recording: TerminalRecordingListItem | undefined,
): HeldRemoval {
  const title = recording === undefined ? 'The recording' : getRecordingDisplayTitle(recording)
  return {
    // With no scope there is no list to offer Undo, and the removal asks.
    scope: undoScope ?? 'recordings:none',
    key: recordingId,
    text: `${title} deleted.`,
    failedTitle: `${title} was not deleted`,
    commit: async () => {
      await client.delete(recordingId)
      client.invalidate()
    },
  }
}

/** One server's recordings, newest first, with search and date groups. */
function useRecordingsLibrary(client: RecordingsClient, undoScope?: string) {
  const confirm = useConfirm()
  const [loadedRecordings, setRecordings] = useState<TerminalRecordingListItem[]>([])
  // The rows as last rendered, for handlers that must not wait for a render.
  const loadedRef = useRef(loadedRecordings)
  loadedRef.current = loadedRecordings
  // Recordings that match on the server, shown or not; and every recording,
  // as last read without a search.
  const [total, setTotal] = useState(0)
  const [allTotal, setAllTotal] = useState<number>()
  // A page came back short: the server has nothing older to give.
  const [exhausted, setExhausted] = useState(false)
  // The search the rows on show were read for.
  const [loadedSearch, setLoadedSearch] = useState<string>()
  // A deleted recording leaves the timeline at once; the server is told when
  // its Undo toast has gone (rule 32).
  const removals = useHeldRemovals(undoScope)
  const recordings = useMemo(
    () => loadedRecordings.filter((recording) => !removals.held.has(recording.recordingId)),
    [loadedRecordings, removals.held],
  )
  // Wherever the deletion was asked from, the timeline drops the row for good
  // once the server has accepted it.
  useEffect(
    () =>
      undoableRemovals.onRemoved((scope, recordingId) => {
        if (scope !== undoScope) return
        // The server holds one fewer. It counted in the shown total only if
        // it was loaded here: a search may not have matched it.
        if (loadedRef.current.some((recording) => recording.recordingId === recordingId))
          setTotal((current) => Math.max(0, current - 1))
        setAllTotal((current) => (current === undefined ? current : Math.max(0, current - 1)))
        setRecordings((current) => current.filter((recording) => recording.recordingId !== recordingId))
      }),
    [undoScope],
  )
  const [query, setQuery] = useState('')
  // Searching asks the server, so a recording matches however far down the
  // timeline it sits; typing settles before the server is asked.
  const search = useDebouncedValue(query.trim(), SEARCH_SETTLE_MS)
  const [isLoading, setIsLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [listError, setListError] = useState<RecordingsListError>()
  const [loadedAt, setLoadedAt] = useState<number>()
  const loadedAtRef = useRef<number | undefined>(undefined)
  // How many pages are on show; a read reads that many again.
  const pagesRef = useRef(1)
  // A read started before the search changed must not land after it.
  const readRef = useRef(0)

  const readPage = useCallback(
    async (offset: number) =>
      client.list({ ...(search === '' ? {} : { search }), limit: RECORDINGS_PAGE_SIZE, offset }),
    [client, search],
  )

  const showTotal = useCallback(
    (next: number) => {
      setTotal(next)
      if (search === '') setAllTotal(next)
    },
    [search],
  )

  const loadRecordings = useCallback(async (): Promise<TerminalRecordingListItem[]> => {
    const read = ++readRef.current
    setIsLoading(true)
    try {
      // Every read here is a person asking for the current timeline: another
      // tab may have recorded or deleted since, so never answer from the cache.
      client.invalidate()
      const items: RecordingListItem[] = []
      const seen = new Set<string>()
      let nextTotal = 0
      let lastPageShort = false
      let pagesRead = 0
      for (let page = 0; page < pagesRef.current; page += 1) {
        const result = await readPage(page * RECORDINGS_PAGE_SIZE)
        // A newer read (another search) has taken over: stop asking.
        if (read !== readRef.current) return []
        pagesRead = page + 1
        nextTotal = result.total
        for (const item of result.items) {
          if (seen.has(item.recordingId)) continue
          seen.add(item.recordingId)
          items.push(item)
        }
        if (result.items.length < RECORDINGS_PAGE_SIZE) {
          lastPageShort = true
          break
        }
        if (items.length >= nextTotal) break
      }
      if (read !== readRef.current) return []
      const nextRecordings = items.map(toRecordingMetadata)
      setRecordings(nextRecordings)
      setLoadedSearch(search)
      // Fewer pages may hold what is shown now: Load more follows on from them.
      pagesRef.current = Math.max(1, pagesRead)
      setExhausted(lastPageShort)
      showTotal(nextTotal)
      loadedAtRef.current = Date.now()
      setLoadedAt(loadedAtRef.current)
      // A failure is cleared by a read that works, not by asking again.
      setListError(undefined)
      return nextRecordings
    } catch (error) {
      if (read !== readRef.current) return []
      // The read for this search is over, though it failed: the banner says so.
      setLoadedSearch(search)
      const reason = error instanceof Error ? error.message : String(error)
      // Rule 44: what was read before stays on show, and says how old it is.
      setListError(
        loadedAtRef.current === undefined
          ? { title: 'Recordings could not be read', detail: reason }
          : staleNotice({ what: 'recordings', loadedAt: loadedAtRef.current, reason }),
      )
      return []
    } finally {
      if (read === readRef.current) setIsLoading(false)
    }
  }, [client, readPage, search, showTotal])

  useEffect(() => {
    // A new search starts again from its newest page.
    pagesRef.current = 1
    setLoadingMore(false)
    void loadRecordings()
  }, [loadRecordings])

  /** The next page, added below the recordings on show. */
  const loadMore = useCallback(async () => {
    const read = readRef.current
    const page = pagesRef.current
    setLoadingMore(true)
    try {
      client.invalidate()
      // From what is loaded rather than from whole pages: a deletion that has
      // reached the server moved every older recording up one place.
      const result = await readPage(loadedRef.current.length)
      if (read !== readRef.current) return
      pagesRef.current = page + 1
      showTotal(result.total)
      setExhausted(result.items.length < RECORDINGS_PAGE_SIZE)
      setRecordings((current) => {
        const seen = new Set(current.map((recording) => recording.recordingId))
        return [...current, ...result.items.filter((item) => !seen.has(item.recordingId)).map(toRecordingMetadata)]
      })
      setListError(undefined)
    } catch (error) {
      if (read !== readRef.current) return
      setListError({
        title: 'More recordings could not be read',
        detail: error instanceof Error ? error.message : String(error),
      })
    } finally {
      if (read === readRef.current) setLoadingMore(false)
    }
  }, [client, readPage, showTotal])

  /**
   * The timeline's periodic re-read: one request, for the newest page. Older
   * pages already shown stay, so the tick costs the same however far a person
   * has paged (ADR-0028).
   */
  const refreshNewest = useCallback(async () => {
    if (pagesRef.current <= 1) return loadRecordings()
    const read = readRef.current
    try {
      client.invalidate()
      const result = await readPage(0)
      if (read !== readRef.current) return []
      const newest = result.items.map(toRecordingMetadata)
      showTotal(result.total)
      setRecordings((current) => {
        if (newest.length < RECORDINGS_PAGE_SIZE) return newest
        // Keep what was shown below the newest page's last recording; above
        // it, the page just read is the truth.
        const last = newest[newest.length - 1]
        const ids = new Set(newest.map((recording) => recording.recordingId))
        const older = current.filter(
          (recording) => !ids.has(recording.recordingId) && isOlderThan(recording, last),
        )
        return [...newest, ...older]
      })
      loadedAtRef.current = Date.now()
      setLoadedAt(loadedAtRef.current)
      setListError(undefined)
      return newest
    } catch (error) {
      if (read !== readRef.current || loadedAtRef.current === undefined) return []
      setListError(
        staleNotice({
          what: 'recordings',
          loadedAt: loadedAtRef.current,
          reason: error instanceof Error ? error.message : String(error),
        }),
      )
      return []
    }
  }, [client, loadRecordings, readPage, showTotal])

  // Rows held for Undo are off the timeline, and out of its count.
  const held = loadedRecordings.length - recordings.length
  const shownTotal = Math.max(recordings.length, total - held)
  const shownAllTotal = allTotal === undefined ? undefined : Math.max(0, allTotal - held)
  // While a search is typed and not yet read, or cleared and not yet re-read,
  // the rows belong to the search before: say so rather than count them.
  const settled = loadedSearch === query.trim()
  const hasMore = !exhausted && loadedRecordings.length < total

  const groupedRecordings = useMemo(() => {
    const groups = new Map<string, TerminalRecordingListItem[]>()
    for (const recording of recordings) {
      const key = recording.startedAt?.slice(0, 10) || 'Unknown'
      const items = groups.get(key) ?? []
      items.push(recording)
      groups.set(key, items)
    }
    return [...groups.entries()]
  }, [recordings])

  const deleteRecording = useCallback(
    async (recordingId: string): Promise<boolean> => {
      const listed = recordings.find((recording) => recording.recordingId === recordingId)
      try {
        const outcome = await removeWithUndo(
          recordingRemoval(client, undoScope, recordingId, listed),
          () => confirm(deleteRecordingQuestion(listed)),
        )
        if (outcome === 'cancelled') return false
        if (outcome === 'removed') void loadRecordings()
      } catch (error) {
        setListError({
          title: 'The recording was not deleted',
          detail: error instanceof Error ? error.message : String(error),
        })
        return false
      }
      return true
    },
    [client, confirm, loadRecordings, recordings, undoScope],
  )

  return {
    ...(shownAllTotal === undefined ? {} : { allTotal: shownAllTotal }),
    deleteFailure: removals.failure,
    clearDeleteFailure: removals.clearFailure,
    deleteRecording,
    groupedRecordings,
    hasMore,
    // A search typed but not yet sent is still loading: what is shown is
    // for the search before it.
    isLoading: isLoading || !settled,
    listError,
    loadMore,
    loadRecordings,
    refreshNewest,
    loadedAt,
    loadingMore,
    query,
    recordings,
    setQuery,
    // A cleared search counts every recording, as last read, until re-read.
    total: settled || query.trim() !== '' ? shownTotal : (shownAllTotal ?? shownTotal),
  }
}

function RecordingsWindowContent({ client }: { readonly client: RecordingsClient }) {
  const confirm = useConfirm()
  const library = useRecordingsLibrary(client)
  const { loadRecordings, recordings } = library
  const [selectedRecordingId, setSelectedRecordingId] = useState<string | null>(null)

  useEffect(() => {
    setSelectedRecordingId((current) =>
      current && recordings.some((recording) => recording.recordingId === current)
        ? current
        : recordings[0]?.recordingId ?? null)
  }, [recordings])

  const selectedRecording = recordings.find((recording) => recording.recordingId === selectedRecordingId) ?? null

  const onDelete = async () => {
    if (!selectedRecordingId || !selectedRecording) {
      return
    }
    if (!(await confirm(deleteRecordingQuestion(selectedRecording)))) {
      return
    }
    await client.delete(selectedRecording.recordingId)
    setSelectedRecordingId(null)
    await loadRecordings()
  }

  return (
    <SharedRecordingsRouteBody library={<SharedRecordingsLibraryPane
        groupedRecordings={library.groupedRecordings}
        {...(library.listError === undefined ? {} : { error: library.listError })}
        isLoading={library.isLoading}
        onQueryChange={library.setQuery}
        onRefresh={() => void loadRecordings()}
        onSelect={setSelectedRecordingId}
        paging={{
          total: library.total,
          ...(library.allTotal === undefined ? {} : { allTotal: library.allTotal }),
          hasMore: library.hasMore,
          loadingMore: library.loadingMore,
          onLoadMore: () => void library.loadMore(),
        }}
        query={library.query}
        recordings={recordings}
        selectedRecordingId={selectedRecordingId}
        titleFor={getRecordingDisplayTitle}
        durationFor={recordingLength}
      />}>
        <RecordingsReplayPane
          client={client}
          onDelete={onDelete}
          selectedRecording={selectedRecording}
        />
    </SharedRecordingsRouteBody>
  )
}

/**
 * The recordings timeline as a list of its own: choosing a recording asks for
 * its replay rather than showing it here, so the list stays as it was.
 */
export function RecordingsTimeline({
  client,
  server,
  isVisible,
  onOpen,
  onOpenSettings,
  undoScope,
}: {
  /** Names this timeline as the place deletions of its recordings offer Undo. */
  readonly undoScope?: string
  readonly client: RecordingsClient
  /** The server these recordings are on, where a person can choose another. */
  readonly server?: RecordingsServerChoice
  /** The timeline is read again each time it comes back on screen. */
  readonly isVisible: boolean
  readonly onOpen: (recording: Readonly<{ recordingId: string; title: string }>) => void
  /** Open Settings at Recording, offered while there are no recordings. */
  readonly onOpenSettings: () => void
}) {
  const library = useRecordingsLibrary(client, undoScope)
  const { loadRecordings, recordings } = library
  const wasVisible = useRef(isVisible)
  useEffect(() => {
    if (isVisible && !wasVisible.current) void loadRecordings()
    wasVisible.current = isVisible
  }, [isVisible, loadRecordings])
  // The server publishes no recording events; while on screen, the timeline
  // reads itself again so a recording started or finished elsewhere appears.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!isVisible) return
    const timer = window.setInterval(() => {
      setNow(Date.now())
      void library.refreshNewest()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [isVisible, library.refreshNewest])
  const compact = useCompactHome()
  const updatedLabel = library.loadedAt === undefined ? undefined : updatedAgo(library.loadedAt, Math.max(now, library.loadedAt))

  return (
    <div className="recordings-home" data-terminay-recordings-timeline="true">
      <SharedRecordingsLibraryPane
        groupedRecordings={library.groupedRecordings}
        {...(server === undefined ? {} : { server })}
        {...(library.listError === undefined
          ? library.deleteFailure === undefined
            ? {}
            : { error: library.deleteFailure }
          : { error: library.listError })}
        inPage={<UndoToast scope={undoScope} />}
        isLoading={library.isLoading}
        onQueryChange={library.setQuery}
        onRefresh={() => {
          library.clearDeleteFailure()
          void loadRecordings()
        }}
        onDelete={(recordingId) => void library.deleteRecording(recordingId)}
        onOpenSettings={onOpenSettings}
        updatedLabel={updatedLabel}
        onSelect={(recordingId) => {
          const recording = recordings.find((candidate) => candidate.recordingId === recordingId)
          if (recording !== undefined) onOpen({ recordingId, title: getRecordingDisplayTitle(recording) })
        }}
        paging={{
          total: library.total,
          ...(library.allTotal === undefined ? {} : { allTotal: library.allTotal }),
          hasMore: library.hasMore,
          loadingMore: library.loadingMore,
          onLoadMore: () => void library.loadMore(),
        }}
        query={library.query}
        recordings={recordings}
        selectedRecordingId={null}
        titleFor={getRecordingDisplayTitle}
        durationFor={recordingLength}
        layout="page"
        compact={compact}
      />
    </div>
  )
}

/** One recording's replay, on its own. Deleting it ends the replay. */
export function RecordingReplay({
  client,
  onDeleted,
  onTitle,
  recordingId,
  showTimeline,
  undoScope,
}: {
  /** Brings that timeline forward, so its toast is on screen. */
  readonly showTimeline?: () => void
  /** The timeline that offers Undo for this recording's deletion. */
  readonly undoScope?: string
  readonly client: RecordingsClient
  readonly onDeleted: () => void
  readonly onTitle?: (title: string) => void
  readonly recordingId: string
}) {
  const confirm = useConfirm()
  const [recording, setRecording] = useState<TerminalRecordingListItem | null>(null)
  const [error, setError] = useState<RecordingsListError>()

  useEffect(() => {
    let current = true
    setError(undefined)
    client.invalidate()
    // By id, so a recording far down the timeline is found as readily as the newest.
    void client.get(recordingId).then(
      (item) => {
        if (!current) return
        if (item === undefined) {
          setRecording(null)
          setError({ title: 'This recording is no longer on the server' })
          return
        }
        setRecording(toRecordingMetadata(item))
      },
      (error: unknown) => {
        if (current) {
          setError({
            title: 'The recording could not be read',
            detail: error instanceof Error ? error.message : String(error),
          })
        }
      },
    )
    return () => {
      current = false
    }
  }, [client, recordingId])

  useEffect(() => {
    if (recording !== null) onTitle?.(getRecordingDisplayTitle(recording))
  }, [onTitle, recording])

  const onDelete = async () => {
    if (recording === null) return
    // The replay closes, so the timeline comes forward first to offer Undo.
    if (showTimeline !== undefined && undoScope !== undefined) {
      showTimeline()
      await undoableRemovals.whenHosted(undoScope)
    }
    const outcome = await removeWithUndo(
      recordingRemoval(client, undoScope, recording.recordingId, recording),
      () => confirm(deleteRecordingQuestion(recording)),
    )
    if (outcome !== 'cancelled') onDeleted()
  }

  return (
    <Page
      panes
      label={recording === null ? 'Recording' : getRecordingDisplayTitle(recording)}
      className="recordings-replay"
      data={{ 'data-terminay-recording-replay': recordingId }}
    >
      <div className="recordings-main">
        {error === undefined ? null : (
          <Banner
            role="alert"
            title={error.title}
            {...(error.detail === undefined ? {} : { detail: error.detail })}
          />
        )}
        <RecordingsReplayPane
          client={client}
          onDelete={onDelete}
          deleteOffersUndo={showTimeline !== undefined && undoScope !== undefined}
          selectedRecording={recording}
        />
      </div>
    </Page>
  )
}

function RecordingsReplayPane({
  client,
  deleteOffersUndo = false,
  onDelete,
  selectedRecording,
}: {
  readonly client: RecordingsClient
  /** Delete does not ask here, so its menu label has no ellipsis. */
  readonly deleteOffersUndo?: boolean
  readonly onDelete: () => Promise<void>
  readonly selectedRecording: TerminalRecordingListItem | null
}) {
  const { settings } = useOptionalTerminalSettings()
  const appearance = useResolvedAppearance()
  const readRecordingChunk = useCallback(
    (request: { recordingId: string; start?: number; maxBytes?: number }) => client.replay(request.recordingId, request),
    [client],
  )
  const terminalViewportRef = useRef<HTMLDivElement | null>(null)
  const terminalRootRef = useRef<HTMLDivElement | null>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const animationFrameRef = useRef<number | null>(null)
  const indexAbortRef = useRef<AbortController | null>(null)
  const playStartedAtRef = useRef(0)
  const playOffsetRef = useRef(0)
  const playbackAbortRef = useRef<AbortController | null>(null)
  const replayCursorRef = useRef<ReplayCursor | null>(null)
  const replayIndexRef = useRef<ReplayIndex | null>(null)
  const seekAbortRef = useRef<AbortController | null>(null)
  const playheadRef = useRef(0)
  const displayScaleRef = useRef(1)
  const measureFrameRef = useRef<number | null>(null)
  const selectedRecordingId = selectedRecording?.recordingId ?? null
  const [replayIndex, setReplayIndex] = useState<ReplayIndex | null>(null)
  const [isReplayLoading, setIsReplayLoading] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)
  const [replayWarning, setReplayWarning] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playhead, setPlayhead] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [scaleMode, setScaleMode] = useState<ReplayScaleMode>('fit')
  const [themeMode, setThemeMode] = useState<ReplayThemeMode>('recorded')
  const [customScale, setCustomScale] = useState(1)
  const [terminalSize, setTerminalSize] = useState<ElementSize>({ height: 1, width: 1 })
  const [viewportSize, setViewportSize] = useState<ElementSize>({ height: 1, width: 1 })
  const [showsFacts, setShowsFacts] = useState(false)
  const wide = usePageWide()
  useEffect(() => {
    playheadRef.current = playhead
  }, [playhead])

  const measureTerminal = useCallback(() => {
    if (measureFrameRef.current !== null) {
      return
    }

    measureFrameRef.current = window.requestAnimationFrame(() => {
      measureFrameRef.current = null
      const terminalElement = terminalRootRef.current
      if (!terminalElement) {
        return
      }

      const nextSize = measureReplayTerminal(terminalElement)

      setTerminalSize((current) => {
        if (current.height === nextSize.height && current.width === nextSize.width) {
          return current
        }

        return nextSize
      })
    })
  }, [])

  useEffect(() => {
    return () => {
      if (measureFrameRef.current !== null) {
        window.cancelAnimationFrame(measureFrameRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const viewport = terminalViewportRef.current
    if (!viewport) {
      return
    }

    const updateViewportSize = () => {
      const nextSize = {
        height: Math.max(1, viewport.clientHeight),
        width: Math.max(1, viewport.clientWidth),
      }

      setViewportSize((current) => {
        if (current.height === nextSize.height && current.width === nextSize.width) {
          return current
        }

        return nextSize
      })
    }

    updateViewportSize()
    const resizeObserver = new ResizeObserver(updateViewportSize)
    resizeObserver.observe(viewport)

    return () => {
      resizeObserver.disconnect()
    }
  }, [])

  const fitScale = useMemo(() => {
    const availableWidth = Math.max(1, viewportSize.width - TERMINAL_STAGE_BORDER_SIZE)
    const availableHeight = Math.max(1, viewportSize.height - TERMINAL_STAGE_BORDER_SIZE)
    return Math.min(1, availableWidth / terminalSize.width, availableHeight / terminalSize.height)
  }, [terminalSize.height, terminalSize.width, viewportSize.height, viewportSize.width])

  const displayScale = scaleMode === 'fit' ? fitScale : scaleMode === 'actual' ? 1 : customScale
  displayScaleRef.current = displayScale
  const renderedTerminalSize = useMemo(
    () => ({
      height: Math.max(1, Math.ceil(terminalSize.height * displayScale)),
      width: Math.max(1, Math.ceil(terminalSize.width * displayScale)),
    }),
    [displayScale, terminalSize.height, terminalSize.width],
  )
  const recordedTheme = selectedRecording?.theme ?? null
  const canUseRecordedTheme = recordedTheme !== null
  const replayThemeMode = themeMode === 'recorded' && canUseRecordedTheme ? 'recorded' : 'current'
  const zoomValue = scaleMode === 'fit' ? 'fit' : String(Math.round(displayScale * 100))
  const replayTheme = useMemo(() => {
    try {
      if (replayThemeMode === 'recorded' && recordedTheme) {
        return recordedTheme
      }

      return resolveTerminalTheme(
        themeForAppearance(settings?.theme ? settings : defaultTerminalSettings, appearance),
        getRecordingTabColor(selectedRecording),
      )
    } catch (error) {
      console.error('Failed to resolve the recordings replay theme', error)
      return defaultTerminalSettings.theme
    }
  }, [appearance, recordedTheme, replayThemeMode, selectedRecording, settings])

  const seekToTime = useCallback(async (time: number) => {
    const terminal = terminalRef.current
    const index = replayIndexRef.current
    if (!terminal || !index) {
      return false
    }

    seekAbortRef.current?.abort()
    playbackAbortRef.current?.abort()
    const controller = new AbortController()
    seekAbortRef.current = controller
    setErrorText(null)
    try {
      replayCursorRef.current = await restoreReplayCursor(
        index,
        time,
        terminal,
        readRecordingChunk,
        controller.signal,
      )
      if (!controller.signal.aborted) {
        setPlayhead(Math.max(0, Math.min(time, index.duration)))
        measureTerminal()
        return true
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setErrorText(error instanceof Error ? error.message : String(error))
      }
    }
    return false
  }, [measureTerminal, readRecordingChunk])

  useEffect(() => {
    const root = terminalRootRef.current
    if (!root) {
      return
    }

    if (selectedRecordingId === null) {
      root.replaceChildren()
      return
    }

    setIsPlaying(false)
    root.replaceChildren()
    let terminal: Terminal | undefined
    let restoreMouseCoordinates = () => {}
    try {
      terminal = new Terminal({
        ...buildReplayTerminalOptions(settings ?? defaultTerminalSettings, replayTheme),
        allowProposedApi: true,
        cols: replayIndexRef.current?.cols ?? 80,
        disableStdin: false,
        rows: replayIndexRef.current?.rows ?? 24,
      })
      terminal.loadAddon(new Unicode11Addon())
      terminal.unicode.activeVersion = '11'
      terminal.open(root)
      // Replay uses the DOM renderer. Live split panes keep WebGL; a scaled
      // replay canvas in an auxiliary window is not a shared atlas surface.
      restoreMouseCoordinates = patchReplayTerminalMouseCoordinates(terminal, () => displayScaleRef.current)
      terminal.attachCustomKeyEventHandler(() => false)
      terminal.focus()
      terminalRef.current = terminal
    } catch (error) {
      console.error('Failed to open the recordings replay terminal', error)
      terminal?.dispose()
      terminalRef.current = null
      return
    }
    if (!terminal) {
      return
    }
    const resizeObserver = new ResizeObserver(measureTerminal)
    resizeObserver.observe(root)
    if (terminal.element) {
      resizeObserver.observe(terminal.element)
    }
    const screen = root.querySelector<HTMLElement>('.xterm-screen')
    if (screen) {
      resizeObserver.observe(screen)
    }
    measureTerminal()

    window.requestAnimationFrame(() => {
      if (replayIndexRef.current) {
        void seekToTime(playheadRef.current)
        terminal.focus()
      }
      measureTerminal()
    })

    return () => {
      resizeObserver.disconnect()
      seekAbortRef.current?.abort()
      playbackAbortRef.current?.abort()
      restoreMouseCoordinates()
      terminal.dispose()
      terminalRef.current = null
    }
  }, [measureTerminal, replayTheme, seekToTime, selectedRecordingId, settings])

  useEffect(() => {
    const terminal = terminalRef.current
    if (!terminal) {
      return
    }

    const options = buildReplayTerminalOptions(settings ?? defaultTerminalSettings, replayTheme)
    terminal.options.cursorBlink = options.cursorBlink
    terminal.options.cursorStyle = options.cursorStyle
    terminal.options.fontFamily = options.fontFamily
    terminal.options.fontSize = options.fontSize
    terminal.options.fontWeight = options.fontWeight
    terminal.options.fontWeightBold = options.fontWeightBold
    terminal.options.letterSpacing = options.letterSpacing
    terminal.options.lineHeight = options.lineHeight
    terminal.options.theme = options.theme
    terminal.refresh(0, terminal.rows - 1)
    measureTerminal()
  }, [measureTerminal, replayTheme, settings])

  useEffect(() => {
    const recordingId = selectedRecording?.recordingId
    indexAbortRef.current?.abort()
    seekAbortRef.current?.abort()
    playbackAbortRef.current?.abort()
    setIsPlaying(false)
    setPlayhead(0)
    setReplayWarning(null)
    replayCursorRef.current = null
    replayIndexRef.current = null
    setReplayIndex(null)
    terminalRef.current?.reset()
    if (!recordingId) {
      return
    }

    const controller = new AbortController()
    indexAbortRef.current = controller
    setErrorText(null)
    setIsReplayLoading(true)
    void buildReplayIndex(recordingId, readRecordingChunk, controller.signal)
      .then(async (index) => {
        if (controller.signal.aborted) {
          return
        }
        replayIndexRef.current = index
        setReplayIndex(index)
        const warnings = [
          index.malformedRecordCount > 0
            ? `${index.malformedRecordCount} malformed replay record${index.malformedRecordCount === 1 ? ' was' : 's were'} skipped.`
            : null,
          index.truncatedTail ? 'The recording ends with an incomplete record; the valid prefix remains playable.' : null,
        ].filter(Boolean)
        setReplayWarning(warnings.join(' ') || null)
        setScaleMode('fit')
        await seekToTime(0)
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setErrorText(error instanceof Error ? error.message : String(error))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsReplayLoading(false)
        }
      })

    return () => {
      controller.abort()
    }
  }, [readRecordingChunk, seekToTime, selectedRecording?.recordingId])

  const stopAnimation = useCallback(() => {
    if (animationFrameRef.current !== null) {
      window.cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = null
    }
  }, [])

  useEffect(() => {
    stopAnimation()
    playbackAbortRef.current?.abort()
    if (!isPlaying || !replayIndex) {
      return
    }

    const controller = new AbortController()
    playbackAbortRef.current = controller
    let advancing = false
    playStartedAtRef.current = performance.now()
    playOffsetRef.current = playheadRef.current

    const tickPlayback = () => {
      if (controller.signal.aborted) {
        return
      }
      if (advancing) {
        animationFrameRef.current = window.requestAnimationFrame(tickPlayback)
        return
      }
      const terminal = terminalRef.current
      const cursor = replayCursorRef.current
      if (!terminal || !cursor) {
        setIsPlaying(false)
        return
      }

      const elapsed = playOffsetRef.current + ((performance.now() - playStartedAtRef.current) / 1000) * speed
      const nextTime = Math.min(elapsed, replayIndex.duration)
      advancing = true
      void advanceReplayCursor(
        cursor,
        nextTime,
        terminal,
        readRecordingChunk,
        controller.signal,
      )
        .then(() => {
          if (controller.signal.aborted) {
            return
          }
          setPlayhead(nextTime)
          measureTerminal()
          if (nextTime >= replayIndex.duration) {
            setIsPlaying(false)
            return
          }
          animationFrameRef.current = window.requestAnimationFrame(tickPlayback)
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            setErrorText(error instanceof Error ? error.message : String(error))
            setIsPlaying(false)
          }
        })
        .finally(() => {
          advancing = false
        })
    }

    animationFrameRef.current = window.requestAnimationFrame(tickPlayback)
    return () => {
      controller.abort()
      stopAnimation()
    }
  }, [isPlaying, measureTerminal, readRecordingChunk, replayIndex, speed, stopAnimation])

  const onTogglePlay = () => {
    if (!replayIndex || isReplayLoading) {
      return
    }
    if (isPlaying) {
      setIsPlaying(false)
      return
    }
    if (playhead >= replayIndex.duration) {
      void seekToTime(0).then((restored) => {
        if (restored) {
          setIsPlaying(true)
        }
      })
      return
    }
    setIsPlaying(true)
  }

  const onRestart = () => {
    setIsPlaying(false)
    setPlayhead(0)
    void seekToTime(0)
  }

  const onScrub = (value: number) => {
    setIsPlaying(false)
    setPlayhead(value)
    void seekToTime(value)
  }

  const updateCustomScale = (nextScale: number) => {
    const normalizedScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale))
    setCustomScale(normalizedScale)
    if (normalizedScale === 1) {
      setScaleMode('actual')
      return
    }

    setScaleMode('custom')
  }

  const onZoomPresetChange = (value: string) => {
    if (value === 'fit') {
      setScaleMode('fit')
      return
    }

    updateCustomScale(Number(value) / 100)
  }

  const onZoomManualInputCommit = (value: string): string => {
    const parsedValue = parseZoomValue(value)
    if (parsedValue === 'fit') {
      setScaleMode('fit')
      return 'Fit'
    }

    if (typeof parsedValue === 'number') {
      updateCustomScale(parsedValue)
      return formatZoomScale(parsedValue)
    }

    return scaleMode === 'fit' ? 'Fit' : formatZoomScale(displayScale)
  }

  const onToggleFitActual = () => {
    if (scaleMode === 'fit') {
      setScaleMode('actual')
      window.requestAnimationFrame(() => {
        terminalViewportRef.current?.scrollTo({ left: 0, top: 0 })
      })
      return
    }

    setScaleMode('fit')
    window.requestAnimationFrame(() => {
      terminalViewportRef.current?.scrollTo({ left: 0, top: 0 })
    })
  }

  const isReady = replayIndex !== null && !isReplayLoading
  const title = selectedRecording ? getRecordingDisplayTitle(selectedRecording) : replayIndex?.title ?? 'Recording'
  const started = selectedRecording ? startTime(selectedRecording.startedAt) : null
  const status = selectedRecording ? recordingStatus(selectedRecording.recordingState) : null
  const reveal = (recordingId: string) => {
    void client.reveal(recordingId).catch((error: unknown) => {
      setErrorText(error instanceof Error ? error.message : String(error))
    })
  }

  return (
    <>
        <PageHeader
          title={title}
          actions={
            selectedRecording === null ? undefined : wide ? (
              <>
                <Button
                  icon={ExternalLink}
                  onClick={() => reveal(selectedRecording.recordingId)}
                  title="Show the .cast file on the server host"
                >
                  Reveal
                </Button>
                <Button kind="danger" icon={Trash2} onClick={() => void onDelete()}>
                  Delete
                </Button>
              </>
            ) : (
              <MenuButton
                icon="more"
                label={`More for ${title}`}
                items={[
                  {
                    id: 'reveal',
                    label: 'Reveal',
                    icon: ExternalLink,
                    detail: 'Show the .cast file on the server host',
                    onSelect: () => reveal(selectedRecording.recordingId),
                  },
                  {
                    id: 'delete',
                    label: deleteOffersUndo ? 'Delete' : 'Delete…',
                    icon: Trash2,
                    danger: true,
                    onSelect: () => void onDelete(),
                  },
                ]}
              />
            )
          }
        />
        {errorText ? <Banner role="alert" title="The replay ran into a problem" detail={errorText} /> : null}
        {replayWarning ? (
          <Banner role="status" title="Parts of this recording could not be read" detail={replayWarning} />
        ) : null}
        {selectedRecording ? (
          <Form card label="About this recording">
            <Row
              title={started === null ? 'Recorded at an unknown time' : `Recorded ${formatAgo(started)}`}
              detail={replayDetail(selectedRecording)}
              {...(status === null ? {} : { value: <Status {...status} /> })}
              action={
                <Button kind="quiet" aria-expanded={showsFacts} onClick={() => setShowsFacts((shown) => !shown)}>
                  {showsFacts ? 'Hide details' : 'Details'}
                </Button>
              }
            />
            {showsFacts
              ? replayFacts(selectedRecording).map(([name, value]) => <Row key={name} title={name} value={value} />)
              : null}
          </Form>
        ) : null}
        <RecordingsRouteErrorBoundary>
        <div
          className={`recordings-terminal-shell recordings-terminal-shell--${scaleMode}`}
          ref={terminalViewportRef}
          onDoubleClick={onToggleFitActual}
        >
          <div
            className="recordings-terminal-stage"
            style={{
              height: renderedTerminalSize.height + TERMINAL_STAGE_BORDER_SIZE,
              width: renderedTerminalSize.width + TERMINAL_STAGE_BORDER_SIZE,
            }}
          >
            <div
              className="recordings-terminal"
              ref={terminalRootRef}
              style={{
                background: typeof replayTheme.background === 'string' ? replayTheme.background : undefined,
                height: terminalSize.height,
                transform: `scale(${displayScale})`,
                transformOrigin: 'top left',
                width: terminalSize.width,
              }}
            />
          </div>
        </div>
        </RecordingsRouteErrorBoundary>
        <footer className="recordings-controls-container">
          <div
            className="recordings-timeline"
            style={
              {
                '--progress': `${replayIndex?.duration ? (Math.min(playhead, replayIndex.duration) / replayIndex.duration) * 100 : 0}%`,
              } as React.CSSProperties
            }
          >
            <input
              className="recordings-range"
              type="range"
              aria-label="Replay position"
              min={0}
              max={replayIndex?.duration ?? 0}
              step={0.1}
              value={Math.min(playhead, replayIndex?.duration ?? 0)}
              onChange={(event) => onScrub(Number(event.target.value))}
              disabled={!isReady}
            />
          </div>
          <div className="recordings-controls">
            <div className="recordings-controls-left">
              <Button
                kind="primary"
                className="recordings-play"
                icon={isPlaying ? Pause : Play}
                onClick={onTogglePlay}
                off={!isReady}
                aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
              >
                {isPlaying ? 'Pause' : 'Play'}
              </Button>
              <Button icon={RotateCcw} onClick={onRestart} off={!isReady} aria-label="Restart replay">
                Restart
              </Button>
              {isReplayLoading ? (
                <span className="recordings-time" role="status">Preparing replay</span>
              ) : (
                <span className="recordings-time">
                  {formatPlaybackTime(playhead)} / {formatPlaybackTime(replayIndex?.duration ?? 0)}
                </span>
              )}
            </div>

            <div className="recordings-controls-right">
              <RecordingsRouteErrorBoundary>
              <ZoomChoice
                disabled={!isReady}
                displayValue={scaleMode === 'fit' ? 'Fit' : formatZoomScale(displayScale)}
                onChange={onZoomPresetChange}
                onManualInputCommit={onZoomManualInputCommit}
                options={ZOOM_PRESETS}
                value={zoomValue}
              />
              <MenuButton
                label="Replay palette"
                items={[
                  {
                    id: 'recorded',
                    label: 'Recorded',
                    detail: 'The theme saved with this recording',
                    ...(canUseRecordedTheme ? {} : { off: 'This recording has no saved theme' }),
                    checked: replayThemeMode === 'recorded',
                    onSelect: () => setThemeMode('recorded'),
                  },
                  {
                    id: 'current',
                    label: 'Current',
                    detail: 'Your current settings theme',
                    checked: replayThemeMode === 'current',
                    onSelect: () => setThemeMode('current'),
                  },
                ]}
                data={{ 'data-terminay-replay-palette': replayThemeMode }}
              >
                Palette: {replayThemeMode === 'recorded' ? 'Recorded' : 'Current'}
              </MenuButton>
              <MenuButton
                label="Playback speed"
                items={PLAYBACK_SPEEDS.map((choice) => ({
                  id: String(choice),
                  label: `${choice}x`,
                  checked: choice === speed,
                  onSelect: () => setSpeed(choice),
                }))}
                data={{ 'data-terminay-replay-speed': String(speed) }}
              >
                Speed: {speed}x
              </MenuButton>
              </RecordingsRouteErrorBoundary>
            </div>
          </div>
        </footer>
    </>
  )
}
