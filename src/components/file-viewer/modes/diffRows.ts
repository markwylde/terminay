import type { GitFileDiffHunk, GitFileDiffLine } from '../../../types/fileViewer'

export type UnifiedDiffRow =
  | { header: string; key: string; kind: 'header' }
  | { key: string; kind: 'line'; line: GitFileDiffLine }

export type SideBySideDiffRow =
  | { header: string; key: string; kind: 'header' }
  | { key: string; kind: 'pair'; left: GitFileDiffLine | null; right: GitFileDiffLine | null }

function lineKey(line: GitFileDiffLine, index: number): string {
  return `${line.type}-${line.oldLineNumber ?? 'n'}-${line.newLineNumber ?? 'n'}-${index}`
}

export function buildUnifiedDiffRows(hunks: GitFileDiffHunk[]): UnifiedDiffRow[] {
  return hunks.flatMap((hunk, hunkIndex) => [
    { header: hunk.header, key: `header-${hunkIndex}`, kind: 'header' as const },
    ...hunk.lines.map((line, lineIndex) => ({
      key: `h${hunkIndex}-${lineKey(line, lineIndex)}`,
      kind: 'line' as const,
      line,
    })),
  ])
}

export function buildSideBySideDiffRows(hunks: GitFileDiffHunk[]): SideBySideDiffRow[] {
  const rows: SideBySideDiffRow[] = []

  for (const [hunkIndex, hunk] of hunks.entries()) {
    rows.push({ header: hunk.header, key: `header-${hunkIndex}`, kind: 'header' })
    let deleted: GitFileDiffLine[] = []
    let added: GitFileDiffLine[] = []
    let blockIndex = 0

    const flushChanges = () => {
      const rowCount = Math.max(deleted.length, added.length)
      for (let index = 0; index < rowCount; index += 1) {
        rows.push({
          key: `h${hunkIndex}-change-${blockIndex}-${index}`,
          kind: 'pair',
          left: deleted[index] ?? null,
          right: added[index] ?? null,
        })
      }
      deleted = []
      added = []
      blockIndex += 1
    }

    for (const line of hunk.lines) {
      if (line.type === 'delete') {
        deleted.push(line)
        continue
      }
      if (line.type === 'add') {
        added.push(line)
        continue
      }

      flushChanges()
      rows.push({
        key: `h${hunkIndex}-context-${line.oldLineNumber ?? line.newLineNumber ?? blockIndex}`,
        kind: 'pair',
        left: line,
        right: line,
      })
    }

    flushChanges()
  }

  return rows
}

/** Tab stop width, matching the CSS `tab-size` the diff renders with. */
export const DIFF_TAB_SIZE = 8

// East Asian wide and fullwidth ranges, plus emoji, which take two monospace cells.
const WIDE_CHARACTER =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u

/** Monospace cells a line occupies before it wraps. */
export function diffLineColumns(value: string): number {
  let columns = 0
  for (const character of value) {
    if (character === '\t') {
      columns += DIFF_TAB_SIZE - (columns % DIFF_TAB_SIZE)
    } else if (WIDE_CHARACTER.test(character)) {
      columns += 2
    } else {
      columns += 1
    }
  }
  return columns
}

/**
 * Visual lines a line of code takes once it wraps at `codeColumns`. Before the
 * code column has been measured (`codeColumns` <= 0) every line takes one.
 */
export function wrappedLineCount(columns: number, codeColumns: number): number {
  if (codeColumns <= 0 || columns <= codeColumns) return 1
  return Math.ceil(columns / codeColumns)
}

/** Monospace cells per row, for each side the layout draws (one for unified, two for side by side). */
export function diffRowColumns(row: UnifiedDiffRow | SideBySideDiffRow): number[] {
  if (row.kind === 'header') return []
  if (row.kind === 'line') return [diffLineColumns(row.line.value)]
  return [row.left ? diffLineColumns(row.left.value) : 0, row.right ? diffLineColumns(row.right.value) : 0]
}

/** Top of every row, plus the total height as the last entry. */
export function diffRowOffsets(heights: readonly number[]): number[] {
  const offsets = new Array<number>(heights.length + 1)
  offsets[0] = 0
  for (let index = 0; index < heights.length; index += 1) {
    offsets[index + 1] = offsets[index] + heights[index]
  }
  return offsets
}

/** First row whose bottom edge is below `position`. */
function rowAt(offsets: readonly number[], position: number): number {
  let low = 0
  let high = offsets.length - 2
  while (low < high) {
    const middle = (low + high) >> 1
    if (offsets[middle + 1] <= position) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return Math.max(0, low)
}

export function getVirtualDiffRange(options: {
  offsets: readonly number[]
  overscan: number
  scrollTop: number
  viewportHeight: number
}): { endIndex: number; startIndex: number } {
  const { offsets, overscan, scrollTop, viewportHeight } = options
  const rowCount = offsets.length - 1
  if (rowCount <= 0) return { endIndex: 0, startIndex: 0 }
  const first = rowAt(offsets, Math.max(0, scrollTop))
  const last = rowAt(offsets, Math.max(0, scrollTop + Math.max(viewportHeight, 1) - 1))
  return {
    endIndex: Math.min(rowCount, last + 1 + overscan),
    startIndex: Math.max(0, first - overscan),
  }
}
