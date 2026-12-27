import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { build } from 'esbuild'

const outputDirectory = await mkdtemp(join(tmpdir(), 'terminay-terminal-clipboard-interaction-'))
const outputPath = join(outputDirectory, 'terminalClipboardInteraction.mjs')

await build({
  bundle: true,
  entryPoints: ['src/components/terminalClipboardInteraction.ts'],
  format: 'esm',
  outfile: outputPath,
  platform: 'node',
})

const { copyTerminalSelection, isTerminalCopySource } = await import(pathToFileURL(outputPath).href)

test.after(async () => {
  await rm(outputDirectory, { recursive: true, force: true })
})

test('terminal selection copy ignores an empty selection without calling the clipboard', async () => {
  let calls = 0
  const copied = await copyTerminalSelection('', async () => {
    calls += 1
  })

  assert.equal(copied, false)
  assert.equal(calls, 0)
})

test('terminal selection copy handles a clipboard denial and permits an immediate retry', async () => {
  const writes = []
  let denied = true
  const writeClipboardText = async (text) => {
    writes.push(text)
    if (denied) {
      throw new Error('clipboard permission denied')
    }
  }

  assert.equal(await copyTerminalSelection('first selection', writeClipboardText), false)
  denied = false
  assert.equal(await copyTerminalSelection('second selection', writeClipboardText), true)
  assert.deepEqual(writes, ['first selection', 'second selection'])
})

// Just enough of a node for the predicate: its ancestors, and what they match.
const xterm = (sessionId) => {
  const panel = { getAttribute: () => sessionId }
  return { closest: () => panel }
}
const element = ({ terminal, field = false, editable = false } = {}) => ({
  closest: (selector) => {
    if (selector === '.xterm') return terminal ? xterm(terminal) : null
    return field || (terminal && selector.includes('.xterm')) ? {} : null
  },
  isContentEditable: editable,
})
const textIn = (parentElement) => ({ parentElement })
const selected = (anchorNode, focusNode = anchorNode) => ({ anchorNode, focusNode, isCollapsed: false })

test('a copy belongs to the terminal only when nothing else is being copied', () => {
  const inside = element({ terminal: 'a' })
  // xterm takes keys through a textarea of its own.
  const helper = element({ terminal: 'a', field: true })
  const plain = element()
  const is = (target, selection = null) => isTerminalCopySource(target, selection, 'a')

  assert.equal(is(helper), true)
  assert.equal(is(plain), true)
  assert.equal(is(plain, { isCollapsed: true, anchorNode: plain, focusNode: plain }), true)
  assert.equal(is(plain, selected(textIn(inside))), true)
  assert.equal(is(null), true)

  assert.equal(is(element({ field: true })), false)
  assert.equal(is(element({ editable: true })), false)
  assert.equal(is(element({ terminal: 'b', field: true })), false)
  // Another split, or a view with an xterm and no session of its own.
  assert.equal(is(element({ terminal: 'b' })), false)
  assert.equal(is(element({ terminal: 'preview' })), false)
  assert.equal(is(textIn(element({ editable: true }))), false)
  assert.equal(is({ parentElement: null }), true)
  assert.equal(is(plain, selected(textIn(plain))), false)
  assert.equal(is(plain, selected(textIn(element({ terminal: 'b' })))), false)
  assert.equal(is(plain, selected(textIn(inside), textIn(plain))), false)
  assert.equal(is(textIn(plain), selected(textIn(plain))), false)
})
