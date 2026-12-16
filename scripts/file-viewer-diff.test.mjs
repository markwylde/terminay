import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const bundleDirectory = await mkdtemp(path.join(os.tmpdir(), 'terminay-file-diff-test-'))

async function bundle(entryPoint, outputName) {
  const outputPath = path.join(bundleDirectory, outputName)
  await build({
    bundle: true,
    entryPoints: [entryPoint],
    format: 'cjs',
    logLevel: 'silent',
    outfile: outputPath,
    platform: 'node',
  })
  return require(outputPath)
}

const {
  buildSideBySideDiffRows,
  buildUnifiedDiffRows,
  diffLineColumns,
  diffRowColumns,
  diffRowOffsets,
  getVirtualDiffRange,
  wrappedLineCount,
} = await bundle(
  'src/components/file-viewer/modes/diffRows.ts',
  'diff-rows.cjs',
)

test.after(async () => {
  await rm(bundleDirectory, { force: true, recursive: true })
})

const hunk = {
  header: '@@ -1,3 +1,4 @@',
  lines: [
    { newLineNumber: 1, oldLineNumber: 1, type: 'context', value: 'same' },
    { newLineNumber: null, oldLineNumber: 2, type: 'delete', value: 'old one' },
    { newLineNumber: null, oldLineNumber: 3, type: 'delete', value: 'old two' },
    { newLineNumber: 2, oldLineNumber: null, type: 'add', value: 'new one' },
    { newLineNumber: 3, oldLineNumber: null, type: 'add', value: 'new two' },
    { newLineNumber: 4, oldLineNumber: null, type: 'add', value: 'new three' },
  ],
}

// @covers file-viewer: Diff mode
test('builds different unified and side-by-side row models', () => {
  const unified = buildUnifiedDiffRows([hunk])
  const sideBySide = buildSideBySideDiffRows([hunk])

  assert.equal(unified.length, 7)
  assert.equal(sideBySide.length, 5)
  assert.equal(sideBySide[1].kind, 'pair')
  assert.equal(sideBySide[1].left.value, 'same')
  assert.equal(sideBySide[1].right.value, 'same')
  assert.equal(sideBySide[2].left.value, 'old one')
  assert.equal(sideBySide[2].right.value, 'new one')
  assert.equal(sideBySide[4].left, null)
  assert.equal(sideBySide[4].right.value, 'new three')
})

// @covers file-viewer: Per-mode resource limits
test('virtual range stays bounded and follows scrolling', () => {
  const offsets = diffRowOffsets(new Array(100_000).fill(30))
  const first = getVirtualDiffRange({ offsets, overscan: 10, scrollTop: 0, viewportHeight: 600 })
  const later = getVirtualDiffRange({ offsets, overscan: 10, scrollTop: 60_000, viewportHeight: 600 })

  assert.deepEqual(first, { endIndex: 30, startIndex: 0 })
  assert.deepEqual(later, { endIndex: 2030, startIndex: 1990 })
})

test('virtual range follows rows of different heights', () => {
  // Row 1 wraps to three lines; rows after it start lower.
  const offsets = diffRowOffsets([30, 70, 30, 30, 30])
  assert.deepEqual(offsets, [0, 30, 100, 130, 160, 190])
  assert.deepEqual(getVirtualDiffRange({ offsets, overscan: 0, scrollTop: 0, viewportHeight: 30 }), {
    endIndex: 1,
    startIndex: 0,
  })
  assert.deepEqual(getVirtualDiffRange({ offsets, overscan: 0, scrollTop: 40, viewportHeight: 80 }), {
    endIndex: 3,
    startIndex: 1,
  })
  assert.deepEqual(getVirtualDiffRange({ offsets, overscan: 1, scrollTop: 185, viewportHeight: 600 }), {
    endIndex: 5,
    startIndex: 3,
  })
  assert.deepEqual(getVirtualDiffRange({ offsets: [0], overscan: 10, scrollTop: 0, viewportHeight: 600 }), {
    endIndex: 0,
    startIndex: 0,
  })
})

// @covers file-viewer: Diff rows fit the pane
test('long lines wrap to the number of lines the code column needs', () => {
  assert.equal(wrappedLineCount(0, 40), 1)
  assert.equal(wrappedLineCount(40, 40), 1)
  assert.equal(wrappedLineCount(41, 40), 2)
  assert.equal(wrappedLineCount(120, 40), 3)
  // Before the column is measured every line takes one.
  assert.equal(wrappedLineCount(500, 0), 1)
})

test('line width counts tabs to their stop and wide characters as two cells', () => {
  assert.equal(diffLineColumns('abc'), 3)
  assert.equal(diffLineColumns('\tx'), 9)
  assert.equal(diffLineColumns('ab\tx'), 9)
  assert.equal(diffLineColumns('漢字'), 4)
  assert.equal(diffLineColumns('🙂'), 2)
})

// @covers file-viewer: Diff rows fit the pane
test('side-by-side rows report both sides so the taller one sets the row', () => {
  const rows = buildSideBySideDiffRows([hunk])
  assert.deepEqual(diffRowColumns(rows[0]), [])
  assert.deepEqual(diffRowColumns(rows[4]), [0, 'new three'.length])
  const unified = buildUnifiedDiffRows([hunk])
  assert.deepEqual(diffRowColumns(unified[1]), ['same'.length])
})
