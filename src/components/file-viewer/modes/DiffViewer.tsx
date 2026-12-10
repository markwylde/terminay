import { Banner, EmptyState, Placeholder } from '@terminay/design-system'
import { type CSSProperties, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useResizeObserver } from '../../../hooks/useResizeObserver'
import type { FileDiffLayout, GitFileDiff, GitFileDiffLine } from '../../../types/fileViewer'
import { renderHighlightedCode } from '../codeHighlight'
import { ViewOptionMenu } from '../ViewOptionMenu'
import {
  buildSideBySideDiffRows,
  buildUnifiedDiffRows,
  getVirtualDiffRange,
  type SideBySideDiffRow,
  type UnifiedDiffRow,
  diffRowColumns,
  diffRowOffsets,
  wrappedLineCount,
} from './diffRows'

type DiffViewerProps = {
  diff: GitFileDiff | null
  error?: string | null
  filePath?: string
  isLoading?: boolean
  layout: FileDiffLayout
  onChangeLayout: (layout: FileDiffLayout) => void
  /** Asks Git again after a failed query. */
  onRetry?: () => void
}

const DIFF_ROW_OVERSCAN = 10
/** One line of code. A row is this times its wrapped lines, plus its padding. */
const DIFF_LINE_HEIGHT = 20
const DIFF_ROW_PADDING_Y = 5
const DIFF_HEADER_HEIGHT = DIFF_LINE_HEIGHT + DIFF_ROW_PADDING_Y * 2
const DIFF_CODE_PADDING_X = 12
/** Old and new line numbers, then the sign. */
const UNIFIED_GUTTER = 88 + 28
/** Line number, then the sign, on each side; each side also draws a 1px divider. */
const SIDE_GUTTER = 52 + 24
const SIDE_DIVIDER = 1
const PROBE_TEXT = '0'.repeat(64)

/** How many monospace cells fit in one row's code column. */
function codeColumnsFor(layout: FileDiffLayout, viewportWidth: number, cellWidth: number): number {
  if (viewportWidth <= 0 || cellWidth <= 0) return 0
  const codeWidth =
    layout === 'unified'
      ? viewportWidth - UNIFIED_GUTTER - DIFF_CODE_PADDING_X * 2
      : viewportWidth / 2 - SIDE_DIVIDER - SIDE_GUTTER - DIFF_CODE_PADDING_X * 2
  return Math.max(1, Math.floor(codeWidth / cellWidth))
}

function estimatedRowHeight(columns: number[], codeColumns: number): number {
  if (columns.length === 0) return DIFF_HEADER_HEIGHT
  const lines = Math.max(...columns.map((count) => wrappedLineCount(count, codeColumns)))
  return lines * DIFF_LINE_HEIGHT + DIFF_ROW_PADDING_Y * 2
}

const LAYOUT_STYLE = {
  '--file-diff-line-height': `${DIFF_LINE_HEIGHT}px`,
  '--file-diff-row-padding-y': `${DIFF_ROW_PADDING_Y}px`,
  '--file-diff-code-padding-x': `${DIFF_CODE_PADDING_X}px`,
  '--file-diff-header-height': `${DIFF_HEADER_HEIGHT}px`,
} as CSSProperties

function DiffLayoutToggle({
  layout,
  onChangeLayout,
}: {
  layout: FileDiffLayout
  onChangeLayout: (layout: FileDiffLayout) => void
}) {
  return (
    <div className="file-diff-layout-toggle">
      <ViewOptionMenu
        id="diff-layout"
        name="Layout"
        label="Diff layout"
        value={layout}
        options={[
          { value: 'unified', label: 'Unified' },
          { value: 'side-by-side', label: 'Side by side' },
        ]}
        onChange={onChangeLayout}
      />
    </div>
  )
}

function UnifiedLine({ filePath, line }: { filePath: string; line: GitFileDiffLine }) {
  return (
    <div
      className={`file-diff-row file-diff-row--${line.type === 'add' ? 'added' : line.type === 'delete' ? 'removed' : 'context'}`}
    >
      <span className="file-diff-row__numbers">
        <span>{line.oldLineNumber ?? ''}</span>
        <span>{line.newLineNumber ?? ''}</span>
      </span>
      <span className="file-diff-row__indicator">
        {line.type === 'add' ? '+' : line.type === 'delete' ? '-' : ' '}
      </span>
      <code className="file-diff-row__content">{renderHighlightedCode(line.value, filePath)}</code>
    </div>
  )
}

function SideCell({
  filePath,
  line,
  side,
}: {
  filePath: string
  line: GitFileDiffLine | null
  side: 'left' | 'right'
}) {
  const lineNumber = side === 'left' ? line?.oldLineNumber : line?.newLineNumber
  const tone = line?.type === 'delete' ? 'removed' : line?.type === 'add' ? 'added' : 'context'

  return (
    <div className={`file-diff-side file-diff-side--${tone}${line ? '' : ' file-diff-side--empty'}`}>
      <span className="file-diff-side__line-number">{lineNumber ?? ''}</span>
      <span className="file-diff-side__indicator">
        {line?.type === 'delete' ? '-' : line?.type === 'add' ? '+' : ' '}
      </span>
      <code className="file-diff-side__content">
        {line ? renderHighlightedCode(line.value, filePath) : null}
      </code>
    </div>
  )
}

function UnifiedVirtualRow({ filePath, row }: { filePath: string; row: UnifiedDiffRow }) {
  return row.kind === 'header' ? (
    <div className="file-diff-row file-diff-row--header">{row.header}</div>
  ) : (
    <UnifiedLine filePath={filePath} line={row.line} />
  )
}

function SideBySideVirtualRow({ filePath, row }: { filePath: string; row: SideBySideDiffRow }) {
  return row.kind === 'header' ? (
    <div className="file-diff-grid-row file-diff-row--header">{row.header}</div>
  ) : (
    <div className="file-diff-grid-row">
      <SideCell filePath={filePath} line={row.left} side="left" />
      <SideCell filePath={filePath} line={row.right} side="right" />
    </div>
  )
}

export function DiffViewer({
  diff,
  error,
  filePath = '',
  isLoading = false,
  layout,
  onChangeLayout,
  onRetry,
}: DiffViewerProps) {
  const [viewportElement, setViewportElement] = useState<HTMLDivElement | null>(null)
  const viewportRef = useCallback((element: HTMLDivElement | null) => setViewportElement(element), [])
  const { height: viewportHeight, width: viewportWidth } = useResizeObserver(viewportElement)
  const [scrollTop, setScrollTop] = useState(0)
  const probeRef = useRef<HTMLElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const [cellWidth, setCellWidth] = useState(0)
  /** Heights the browser drew taller than estimated, by row key, for these rows at this code width. */
  const [measuredHeights, setMeasuredHeights] = useState<{
    codeColumns: number
    heights: Map<string, number>
    rows: unknown
  }>(() => ({ codeColumns: 0, heights: new Map(), rows: null }))
  const unifiedRows = useMemo(() => buildUnifiedDiffRows(diff?.hunks ?? []), [diff?.hunks])
  const sideBySideRows = useMemo(() => buildSideBySideDiffRows(diff?.hunks ?? []), [diff?.hunks])
  const rows: Array<UnifiedDiffRow | SideBySideDiffRow> = layout === 'unified' ? unifiedRows : sideBySideRows
  const rowColumns = useMemo(() => rows.map(diffRowColumns), [rows])
  const codeColumns = codeColumnsFor(layout, viewportWidth, cellWidth)
  const corrections =
    measuredHeights.codeColumns === codeColumns && measuredHeights.rows === rows ? measuredHeights.heights : null
  const offsets = useMemo(
    () =>
      diffRowOffsets(
        rows.map((row, index) =>
          Math.max(estimatedRowHeight(rowColumns[index], codeColumns), corrections?.get(row.key) ?? 0),
        ),
      ),
    [codeColumns, corrections, rowColumns, rows],
  )
  const visibleRange = getVirtualDiffRange({
    offsets,
    overscan: DIFF_ROW_OVERSCAN,
    scrollTop,
    viewportHeight,
  })
  const visibleRows = rows.slice(visibleRange.startIndex, visibleRange.endIndex)

  // Measure one monospace cell as drawn, again whenever the width or font may have changed.
  useLayoutEffect(() => {
    const probe = probeRef.current
    if (!probe || viewportWidth <= 0) return
    const measure = () => {
      const width = probe.getBoundingClientRect().width / PROBE_TEXT.length
      if (width > 0) setCellWidth((current) => (Math.abs(current - width) < 0.001 ? current : width))
    }
    measure()
    let cancelled = false
    void probe.ownerDocument.fonts?.ready.then(() => {
      if (!cancelled) measure()
    })
    return () => {
      cancelled = true
    }
  }, [viewportWidth])

  // A line the estimate got wrong (a wide glyph, a tab after a wrap) grows its row instead of overlapping the next.
  useLayoutEffect(() => {
    const content = contentRef.current
    if (!content || codeColumns <= 0) return
    let grown: Map<string, number> | null = null
    for (const element of content.querySelectorAll<HTMLElement>('[data-row-key]')) {
      const key = element.dataset.rowKey
      const drawn = (element.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0
      if (!key || drawn <= element.offsetHeight) continue
      grown ??= new Map(corrections ?? [])
      grown.set(key, drawn)
    }
    if (grown) setMeasuredHeights({ codeColumns, heights: grown, rows })
  })

  if (isLoading) {
    return (
      <div className="file-diff-viewer file-diff-viewer--empty">
        <Placeholder rows={6} waitingFor="Loading diff" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="file-diff-viewer file-diff-viewer--empty">
        <Banner
          role="alert"
          title="Diff unavailable"
          detail={error}
          {...(onRetry === undefined ? {} : { action: { label: 'Try again', onPress: onRetry } })}
        />
      </div>
    )
  }

  if (!diff?.isTracked || !diff.repositoryRoot) {
    return (
      <div className="file-diff-viewer file-diff-viewer--empty">
        <EmptyState text="Diff unavailable. This file is not tracked by Git in the current repository." />
      </div>
    )
  }

  if (diff.tooLarge) {
    return (
      <div className="file-diff-viewer file-diff-viewer--empty">
        <EmptyState text="Diff too large. This diff exceeds the safe rendering limit. Use Git tooling to inspect the complete change." />
      </div>
    )
  }

  if (diff.isBinary) {
    return (
      <div className="file-diff-viewer file-diff-viewer--empty">
        <EmptyState text="Binary diff. Git reports this file as binary, so there is no text diff to display." />
      </div>
    )
  }

  if (diff.hunks.length === 0) {
    return (
      <div className="file-diff-viewer file-diff-viewer--empty">
        <EmptyState text="No changes. This file matches HEAD." />
      </div>
    )
  }

  return (
    <div className={`file-diff-viewer file-diff-viewer--${layout}`} style={LAYOUT_STYLE}>
      <DiffLayoutToggle layout={layout} onChangeLayout={onChangeLayout} />
      <code ref={probeRef} className="file-diff-viewer__probe" aria-hidden="true">
        {PROBE_TEXT}
      </code>
      <div
        ref={viewportRef}
        className="file-viewer-virtual-surface file-diff-viewer__viewport"
        data-testid="file-diff-virtual-surface"
        data-row-count={rows.length}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        <div
          ref={contentRef}
          className="file-viewer-virtual-surface__content"
          style={{ height: offsets[offsets.length - 1] }}
        >
          {visibleRows.map((row, index) => {
            const rowIndex = visibleRange.startIndex + index
            return (
            <div
              key={row.key}
              data-row-key={row.key}
              className="file-viewer-virtual-surface__row file-diff-virtual-row"
              style={{
                height: offsets[rowIndex + 1] - offsets[rowIndex],
                transform: `translateY(${offsets[rowIndex]}px)`,
              }}
            >
              {layout === 'unified' ? (
                <UnifiedVirtualRow filePath={filePath} row={row as UnifiedDiffRow} />
              ) : (
                <SideBySideVirtualRow filePath={filePath} row={row as SideBySideDiffRow} />
              )}
            </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
