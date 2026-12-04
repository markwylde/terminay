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

const { buildSideBySideDiffRows, buildUnifiedDiffRows, getVirtualDiffRange } = await bundle(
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

test('virtual range stays bounded and follows scrolling', () => {
  const first = getVirtualDiffRange({
    overscan: 10,
    rowCount: 100_000,
    rowHeight: 30,
    scrollTop: 0,
    viewportHeight: 600,
  })
  const later = getVirtualDiffRange({
    overscan: 10,
    rowCount: 100_000,
    rowHeight: 30,
    scrollTop: 60_000,
    viewportHeight: 600,
  })

  assert.deepEqual(first, { endIndex: 30, startIndex: 0 })
  assert.deepEqual(later, { endIndex: 2030, startIndex: 1990 })
})
