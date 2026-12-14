import { Actions, Button } from '@terminay/design-system'

/**
 * How much of the server's timeline is on show. The server lists a page at a
 * time; Load more reads the next while it holds more than is shown.
 */
export type RecordingsPaging = Readonly<{
  /** Recordings that match, on the server: shown or not. */
  total: number
  /** Every recording on the server, as last read without a search. */
  allTotal?: number
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
}>

/** Below the last day, while the server holds more than is shown. */
export function LoadMoreRecordings({
  paging,
  bare = false,
}: Readonly<{ paging: RecordingsPaging | undefined; /** Without the actions row, in a host that spaces it. */ bare?: boolean }>) {
  if (paging === undefined || !paging.hasMore) return null
  const button = (
    <Button busy={paging.loadingMore} onClick={paging.onLoadMore} data-terminay-recordings-load-more="true">
      Load more
    </Button>
  )
  return bare ? button : <Actions>{button}</Actions>
}
