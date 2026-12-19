import {
  Banner,
  Button,
  Choice,
  EmptyState,
  Form,
  formatDate,
  formatSize,
  formatAgo,
  MenuButton,
  Page,
  PageHeader,
  Placeholder,
  Row,
  Search,
  Section,
  Status,
  type StatusName,
} from '@terminay/design-system'
import { type ReactNode, useState } from 'react'
import { CompactToastPage } from '../workspace/compact/CompactToastPage'
import { RecordingsCompactPage, type RecordingsCompactTab } from './RecordingsCompactPage'
import { Play, RefreshCw, Trash2 } from 'lucide-react'
import type { TerminalRecordingListItem } from '../types/terminay'
import { LoadMoreRecordings, type RecordingsPaging } from './LoadMoreRecordings'

export type { RecordingsPaging } from './LoadMoreRecordings'

export type RecordingGroup = readonly [string, readonly TerminalRecordingListItem[]]

/** The server whose recordings are listed, where there is more than one to choose from. */
export type RecordingsServerChoice = Readonly<{
  value: string
  options: readonly Readonly<{ value: string; label: string }>[]
  onChange: (serverId: string) => void
}>

/** What went wrong with the list, and the server's own words for it. */
export type RecordingsListError = Readonly<{ title: string; detail?: string }>

const NO_RECORDINGS =
  'No recordings yet. Start recording from a terminal tab’s menu, or record every new terminal from Settings › Recording.'

/**
 * A recording that did not simply finish, in the shared status words. The
 * finer state follows the word, so "recording" and "interrupted" are not lost.
 */
export function recordingStatus(
  state: TerminalRecordingListItem['recordingState'],
): Readonly<{ status: StatusName; detail?: string }> | null {
  switch (state) {
    case 'recording':
      return { status: 'working', detail: 'recording' }
    case 'interrupted':
      return { status: 'stopped', detail: 'interrupted' }
    case 'failed':
      return { status: 'failed' }
    default:
      return null
  }
}

/**
 * Host-neutral recordings library chrome. Replay, deletion, persistence and
 * transport remain with the host route; browser and Desktop can share only
 * the list, filtering presentation and selection semantics.
 */
export function SharedRecordingsLibraryPane({
  groupedRecordings,
  server,
  error,
  isLoading,
  onQueryChange,
  onRefresh,
  onDelete,
  onOpenSettings,
  paging,
  inPage,
  updatedLabel,
  onSelect,
  query,
  recordings,
  selectedRecordingId,
  titleFor,
  durationFor,
  layout = 'sidebar',
  compact = false,
}: Readonly<{
  groupedRecordings: readonly RecordingGroup[]
  /** Offered beside the search when there is more than one server. */
  server?: RecordingsServerChoice
  error?: RecordingsListError
  isLoading: boolean
  onQueryChange: (query: string) => void
  onRefresh: () => void
  /** Offered on each row of the `page` layout. */
  onDelete?: (recordingId: string) => void
  /** Open Settings at Recording: the empty `page` layout's one action. */
  onOpenSettings?: () => void
  /** The server's total and Load more; without it, what is given is all there is. */
  paging?: RecordingsPaging
  /** Drawn inside the `page` layout's page, wide or on a phone: the Undo toast's host. */
  inPage?: ReactNode
  /** "Updated 3m", shown beside refresh on the `page` layout. */
  updatedLabel?: string
  onSelect: (recordingId: string) => void
  query: string
  recordings: readonly TerminalRecordingListItem[]
  selectedRecordingId: string | null
  titleFor: (recording: TerminalRecordingListItem) => string
  durationFor: (durationMs: number | null) => string
  /** `page` fills a Home tab, in the voice of the other Home pages; `sidebar` is a narrow list beside a replay. */
  layout?: 'sidebar' | 'page'
  /** The `page` layout on a phone: the compact section page. */
  compact?: boolean
}>) {
  // The phone page's tab lives here, so crossing the breakpoint keeps it.
  const [compactTab, setCompactTab] = useState<RecordingsCompactTab>('all')
  const detailFor = (recording: TerminalRecordingListItem) => recordingDetail(recording, durationFor)
  const searching = query.trim() !== ''
  // Every recording the server last said it holds, whatever the search; none
  // until it has answered.
  const everything =
    paging === undefined ? recordings.length : (paging.allTotal ?? paging.total)
  // Search, count, updated time and Refresh wait for something to act on. A
  // search with no match, or just cleared, has no rows but keeps its field.
  const hasRecordings = recordings.length > 0 || searching || everything > 0
  // The server said there are none: neither a re-read nor a failed one takes
  // that back, so the page keeps its message and its action.
  const knownEmpty = layout === 'page' && !hasRecordings && paging?.allTotal === 0
  if (layout === 'page' && compact) {
    return (
      <section className="recordings-page cpage-host" data-shared-route-body="recordings-library">
        <CompactToastPage label="Recordings">
        {inPage}
        <RecordingsCompactPage
          groupedRecordings={groupedRecordings}
          recordings={recordings}
          isLoading={isLoading}
          query={query}
          onQueryChange={onQueryChange}
          onRefresh={onRefresh}
          {...(onDelete === undefined ? {} : { onDelete })}
          {...(onOpenSettings === undefined ? {} : { onOpenSettings })}
          hasRecordings={hasRecordings}
          knownEmpty={knownEmpty}
          {...(paging === undefined ? {} : { paging })}
          onSelect={onSelect}
          {...(updatedLabel === undefined ? {} : { updatedLabel })}
          {...(server === undefined ? {} : { server })}
          titleFor={titleFor}
          durationFor={durationFor}
          detailFor={compactDetail}
          statusFor={recordingStatus}
          timeFor={formatStartTime}
          {...(error === undefined
            ? {}
            : {
                banner: (
                  <Banner
                    role="alert"
                    title={error.title}
                    {...(error.detail === undefined ? {} : { detail: error.detail })}
                    action={{ label: 'Try again', onPress: onRefresh }}
                  />
                ),
              })}
          groupLabel={formatGroupDate}
          tab={compactTab}
          onTab={setCompactTab}
        />
        </CompactToastPage>
      </section>
    )
  }

  const shown = groupedRecordings.reduce((total, [, items]) => total + items.length, 0)
  const refresh = (
    <Button icon={RefreshCw} busy={isLoading} aria-label="Refresh recordings" onClick={onRefresh}>
      Refresh
    </Button>
  )
  const problem =
    error === undefined ? null : (
      <Banner
        role="alert"
        title={error.title}
        {...(error.detail === undefined ? {} : { detail: error.detail })}
        action={{ label: 'Try again', onPress: onRefresh }}
      />
    )
  const search = (
    <Search label="Search recordings" value={query} onChange={onQueryChange} count={paging === undefined ? shown : paging.total} />
  )
  const serverChoice =
    server === undefined ? null : (
      <Choice
        label="Server"
        value={server.value}
        options={server.options.map((option) => ({ value: option.value, label: option.label }))}
        onChange={server.onChange}
        data={{ 'data-terminay-recordings-server-selector': 'true' }}
      />
    )
  // Loading, nothing recorded, or nothing found: said where the rows would be.
  // After a failed first read the banner speaks; "none yet" would be untrue.
  const state =
    recordings.length === 0 ? (
      isLoading && !knownEmpty ? (
        <Placeholder rows={4} two mark={layout === 'page'} waitingFor="Loading recordings" />
      ) : error !== undefined && !knownEmpty ? null : searching && paging !== undefined ? (
        // The server searched every recording, and none matched.
        <EmptyState
          text="No recordings match."
          action={{ label: 'Clear search', kind: 'outlined', onPress: () => onQueryChange('') }}
        />
      ) : (
        <EmptyState
          text={NO_RECORDINGS}
          {...(onOpenSettings === undefined
            ? {}
            : {
                action: {
                  label: 'Open Settings › Recording',
                  kind: 'outlined' as const,
                  onPress: onOpenSettings,
                },
              })}
        />
      )
    ) : shown === 0 ? (
      <EmptyState
        text="No recordings match."
        action={{ label: 'Clear search', kind: 'outlined', onPress: () => onQueryChange('') }}
      />
    ) : null

  if (layout === 'page') {
    const found = paging === undefined ? shown : paging.total
    const count = everything === 1 ? '1 recording' : `${everything} recordings`
    return (
      <section className="recordings-page" data-shared-route-body="recordings-library">
        <Page
          label="Recordings"
          header={
            <PageHeader
              title="Recordings"
              actions={hasRecordings ? (
                <>
                  <span className="recordings-page__meta">
                    <span className="recordings-page__count" data-terminay-recordings-count>
                      {searching ? `${found} of ${count}` : count}
                    </span>
                    {updatedLabel === undefined ? null : <span aria-live="polite">{updatedLabel}</span>}
                  </span>
                  {refresh}
                </>
              ) : undefined}
            />
          }
        >
          {problem}
          {hasRecordings || serverChoice !== null || state !== null ? (
            <div className="recordings-page__find">
              <Form card label={hasRecordings ? 'Find recordings' : 'Recordings'}>
                {hasRecordings ? search : null}
                {serverChoice}
                {state}
              </Form>
            </div>
          ) : null}
          {groupedRecordings.map(([date, items]) => (
            <Section key={date} title={formatGroupDate(date)}>
              <Form card label={formatGroupDate(date)}>
                {items.map((recording) => {
                  const title = titleFor(recording)
                  const status = recordingStatus(recording.recordingState)
                  return (
                    <Row
                      key={recording.recordingId}
                      data-terminay-recording-row={recording.recordingId}
                      mark={<Swatch color={recording.projectColor} />}
                      title={title}
                      detail={detailFor(recording)}
                      {...(status === null ? {} : { value: <Status {...status} /> })}
                      onPress={() => onSelect(recording.recordingId)}
                      {...(onDelete === undefined
                        ? {}
                        : {
                            action: (
                              <MenuButton
                                icon="more"
                                label={`More for ${title}`}
                                items={[
                                  {
                                    id: 'replay',
                                    label: 'Replay',
                                    icon: Play,
                                    onSelect: () => onSelect(recording.recordingId),
                                  },
                                  {
                                    id: 'delete',
                                    label: 'Delete',
                                    icon: Trash2,
                                    danger: true,
                                    onSelect: () => onDelete(recording.recordingId),
                                    data: { 'data-terminay-recording-delete': recording.recordingId },
                                  },
                                ]}
                                data={{ 'data-terminay-recording-more': 'true' }}
                              />
                            ),
                          })}
                    />
                  )
                })}
              </Form>
            </Section>
          ))}
          <LoadMoreRecordings paging={paging} />
          {inPage}
        </Page>
      </section>
    )
  }

  // A list beside its replay: rows on the pane's own ground, the open one selected.
  return (
    <aside className="recordings-sidebar tds-pane" data-shared-route-body="recordings-library">
      <div className="tds-header">
        <PageHeader title="Recordings" actions={refresh} />
      </div>
      {problem}
      {search}
      {serverChoice}
      {state}
      {groupedRecordings.map(([date, items]) => (
        <Section key={date} title={formatGroupDate(date)}>
          {items.map((recording) => {
            const status = recordingStatus(recording.recordingState)
            return (
              <Row
                key={recording.recordingId}
                data-terminay-recording-row={recording.recordingId}
                title={titleFor(recording)}
                detail={detailFor(recording)}
                {...(status === null ? {} : { value: <Status {...status} /> })}
                selected={recording.recordingId === selectedRecordingId}
                onPress={() => onSelect(recording.recordingId)}
              />
            )
          })}
        </Section>
      ))}
      <LoadMoreRecordings paging={paging} />
    </aside>
  )
}

/** The project's colour, as the mark its rows share. */
function Swatch({ color }: Readonly<{ color: string | null }>) {
  return (
    <span
      className="recordings-swatch"
      style={color === null ? undefined : { background: color }}
      aria-hidden="true"
    />
  )
}

function startTime(startedAt: string | null): number | null {
  if (!startedAt) return null
  const time = new Date(startedAt).getTime()
  return Number.isNaN(time) ? null : time
}

/** How long ago it started, for a row that sits under its day. */
function formatStartTime(startedAt: string): string {
  const time = startTime(startedAt)
  return time === null ? '' : formatAgo(time)
}

/** When, how long and how big, then where and how it ran. Only what is known. */
function recordingDetail(
  recording: TerminalRecordingListItem,
  durationFor: (durationMs: number | null) => string,
): string {
  const time = startTime(recording.startedAt)
  return [
    time === null ? null : formatAgo(time),
    recording.durationMs === null ? null : durationFor(recording.durationMs),
    sizeLabel(recording.bytesWritten),
    recording.cwdLabel,
    shellLabel(recording.shellName),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A phone row shows its time and length beside this, so they are left out. */
function compactDetail(recording: TerminalRecordingListItem): string {
  return [recording.projectTitle, recording.cwdLabel, shellLabel(recording.shellName), sizeLabel(recording.bytesWritten)]
    .filter(Boolean)
    .join(' · ')
}

/** `/bin/zsh` reads as `zsh`; "System default" says nothing worth a column. */
function shellLabel(shell: string | null): string | null {
  if (shell === null || shell === 'System default') return null
  return shell.split(/[\\/]/u).at(-1) || null
}

/** Nothing for an empty recording: "0 B" is not worth a column. */
function sizeLabel(bytes: number): string | null {
  return bytes > 0 ? formatSize(bytes) || null : null
}

/** "Today", "Yesterday", or the date for a `YYYY-MM-DD` group. */
function formatGroupDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date)
  if (match === null) return date
  const day = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const daysAgo = Math.round((today.getTime() - day.getTime()) / 86_400_000)
  if (daysAgo === 0) return 'Today'
  if (daysAgo === 1) return 'Yesterday'
  return formatDate(day.getTime())
}
