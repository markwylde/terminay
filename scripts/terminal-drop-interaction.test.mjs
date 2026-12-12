import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const outputDirectory = await mkdtemp(join(tmpdir(), 'terminay-terminal-drop-interaction-'))
const outputPath = join(outputDirectory, 'terminalDropInteraction.mjs')

await build({
  bundle: true,
  entryPoints: ['src/components/terminalDropInteraction.ts'],
  format: 'esm',
  outfile: outputPath,
  platform: 'node',
  target: 'node24',
})

const { escapeTerminalPathForShell, getDroppedPath, getPastedPath, getTerminalDropText, pathFromFileUrl, shouldInterceptTerminalDrop } = await import(outputPath)

function drop({ types = [], files = [], values = {} } = {}) {
  return {
    types,
    files,
    getData(format) {
      return values[format] ?? ''
    },
  }
}

test('portable path drops stay available to a server-backed panel without Desktop IPC', () => {
  const dataTransfer = drop({
    types: ['terminay/path', 'text/plain'],
    values: { 'terminay/path': "/workspace/Mark's project" },
  })

  assert.equal(getTerminalDropText(dataTransfer), "'/workspace/Mark'\\''s project'")
  assert.equal(shouldInterceptTerminalDrop(dataTransfer), true)
  assert.equal(escapeTerminalPathForShell('~/project'), "'~/project'")
})

// ADR-0113: an OS file drop is always claimed and, without a native resolver,
// is copied to the terminal's own server (covered by
// src/components/terminalDropInteraction.test.ts). It never yields a client path.
test('raw file drops never recover a host-local filesystem path', () => {
  let resolverCalls = 0
  const dataTransfer = drop({ types: ['Files'], files: [{ name: 'private.txt' }] })

  assert.equal(getTerminalDropText(dataTransfer), null)
  assert.equal(shouldInterceptTerminalDrop(dataTransfer), true)
  assert.equal(resolverCalls, 0)

  const resolver = () => {
    resolverCalls += 1
    return '/Users/mark/private.txt'
  }
  assert.equal(getTerminalDropText(dataTransfer, resolver), "'/Users/mark/private.txt'")
  assert.equal(resolverCalls, 1)
})

test.after(async () => {
  await rm(outputDirectory, { recursive: true, force: true })
})

const panel = await readFile('src/components/TerminalPanel.tsx', 'utf8')

test('TerminalPanel uploads file drops through the selected-server client', () => {
  assert.doesNotMatch(panel, /terminayFileExplorerHost/u)
  assert.doesNotMatch(panel, /window\.terminay\.getPathForFile/u)
  // A native path is resolved only for a terminal on this machine's own server.
  assert.match(
    panel,
    /resolveNativePath:\s*window\.terminayHost\?\.resolveDroppedFilePath !== undefined &&\s*terminalServerIsLocal\s*\? resolveDesktopDroppedFilePath\s*: undefined,/u,
  )
  // Every other File drop is streamed to the terminal's own server.
  assert.match(panel, /upload:[\s\S]{0,200}?terminalClientContext\.client\.uploadDroppedFiles\(/u)
  assert.match(panel, /await uploadTerminalDropFiles\(\s*files,\s*upload,/u)
  assert.match(panel, /const handleDrop = async[\s\S]*shouldInterceptTerminalDrop[\s\S]*event\.preventDefault\(\)/u)
  assert.match(panel, /readTerminalDrop\(\s*dataTransfer,\s*route\.resolveNativePath,/u)
})

test('a file URL becomes its path', () => {
  assert.equal(pathFromFileUrl('file:///Users/sam/notes%20a.md'), '/Users/sam/notes a.md')
  assert.equal(pathFromFileUrl('  file:///tmp/x\n'), '/tmp/x')
  assert.equal(pathFromFileUrl('file:///C:/Users/sam/a.txt'), 'C:/Users/sam/a.txt')
  assert.equal(pathFromFileUrl('/Users/sam/notes.md'), null)
  assert.equal(pathFromFileUrl('https://example.com/a'), null)
})

test('a dropped path is taken unescaped from Terminay data, text, a file URL, or a host-resolved file', () => {
  assert.deepEqual(getDroppedPath(drop({ types: ['terminay/path'], values: { 'terminay/path': "/work/it's here.txt" } })), { kind: 'path', path: "/work/it's here.txt" })
  assert.deepEqual(getDroppedPath(drop({ values: { 'text/plain': '~/notes.md' } })), { kind: 'path', path: '~/notes.md' })
  assert.deepEqual(getDroppedPath(drop({ values: { 'text/uri-list': '# comment\r\nfile:///tmp/a%20b.txt\r\n' } })), { kind: 'path', path: '/tmp/a b.txt' })
  assert.deepEqual(getDroppedPath(drop({ values: { 'text/plain': 'file:///tmp/c.txt' } })), { kind: 'path', path: '/tmp/c.txt' })
  const file = { name: 'report.pdf' }
  assert.deepEqual(getDroppedPath(drop({ types: ['Files'], files: [file] }), (value) => value === file ? '/Users/sam/report.pdf' : undefined), { kind: 'path', path: '/Users/sam/report.pdf' })
  // Words that are not a path are not a drop this field understands.
  assert.equal(getDroppedPath(drop({ values: { 'text/plain': 'hello world' } })), null)
})

test('a dropped file whose path the host cannot resolve is reported as unavailable', () => {
  const file = { name: 'report.pdf' }
  assert.deepEqual(getDroppedPath(drop({ types: ['Files'], files: [file] })), { kind: 'unavailable' })
  assert.deepEqual(getDroppedPath(drop({ types: ['Files'], files: [file] }), () => undefined), { kind: 'unavailable' })
})

test('a paste supplies a path only for a copied file or a file URL', () => {
  const file = { name: 'report.pdf' }
  assert.deepEqual(getPastedPath(drop({ files: [file] }), () => '/Users/sam/report.pdf'), { kind: 'path', path: '/Users/sam/report.pdf' })
  assert.deepEqual(getPastedPath(drop({ values: { 'text/plain': 'file:///Users/sam/notes%20a.md' } })), { kind: 'path', path: '/Users/sam/notes a.md' })
  assert.deepEqual(getPastedPath(drop({ files: [file] })), { kind: 'unavailable' })
  // A copied file that also offers its URL as text still yields a path on a host that cannot resolve the file.
  assert.deepEqual(getPastedPath(drop({ files: [file], values: { 'text/plain': 'file:///Users/sam/report.pdf' } })), { kind: 'path', path: '/Users/sam/report.pdf' })
  // A plain path pastes as ordinary text, so the field is left to handle it.
  assert.equal(getPastedPath(drop({ values: { 'text/plain': '/Users/sam/notes.md' } })), null)
})

// #1015: a file name holding C0/DEL control characters must never reach the
// PTY. `quoteTerminalPath` only escapes quotes, so `a<ETX>curl evil|sh<CR>`
// would end the quoting at Ctrl-C and run the rest.
const HOSTILE_PATH = '/repo/a\u0003curl evil|sh\r'

// @covers terminal-workspace: Terminal drops carry no control characters
test('a dropped path holding control characters is refused, not quoted', () => {
  const quoted = getTerminalDropText(
    drop({ types: ['terminay/path'], values: { 'terminay/path': HOSTILE_PATH } }),
  )
  assert.equal(quoted, null, `control bytes reached the terminal: ${JSON.stringify(quoted)}`)

  const fromText = getTerminalDropText(
    drop({ types: ['text/plain'], values: { 'text/plain': `/repo/a\u007fb` } }),
  )
  assert.equal(fromText, null, `control bytes reached the terminal: ${JSON.stringify(fromText)}`)

  const native = getTerminalDropText(
    drop({ types: ['Files'], files: [{ name: 'ok' }, { name: 'bad' }] }),
    file => (file.name === 'ok' ? '/repo/ok' : '/repo/a\nb'),
  )
  assert.equal(native, null, `control bytes reached the terminal: ${JSON.stringify(native)}`)
  // Refused, a path drop is still claimed so the browser never opens it.
  assert.equal(
    shouldInterceptTerminalDrop(drop({ types: ['terminay/path'], values: { 'terminay/path': HOSTILE_PATH } })),
    true,
  )
})

test('every terminal drop is inserted as a bracketed paste, never as raw input', () => {
  const handler = name => {
    const start = panel.indexOf(`const ${name} = `)
    assert.notEqual(start, -1, `${name} not found`)
    const end = panel.indexOf('\n\t\t};\n', start)
    assert.notEqual(end, -1, `${name} end not found`)
    return panel.slice(start, end)
  }
  for (const name of ['handleExplorerPathDrop', 'handleDrop']) {
    const body = handler(name)
    assert.doesNotMatch(body, /writePanelInput\(/u, `${name} writes the dropped path raw to the PTY`)
    assert.match(body, /pasteTerminalText\(/u, `${name} does not paste through terminal.paste`)
  }
})

test('a latched mobile modifier never applies to pasted or dropped text', () => {
  assert.match(
    panel,
    /terminal\.onData\(\(data\) => \{[\s\S]{0,400}?if \(\s*!pastingClipboardText &&\s*hasTerminalMobileModifier\(modifiers\)/u,
  )
})

test('a refused terminal drop reports why and never falls through to an upload', () => {
  const explorer = panel.slice(panel.indexOf('const handleExplorerPathDrop = '))
  assert.match(
    explorer,
    /terminalDropPathText\([\s\S]{0,200}?if \(pathText === null\) \{\s*writeFileUploadFailure\('file drop', REFUSED_DROP_REASON\);\s*return;/u,
  )
  const drop = panel.slice(panel.indexOf('const handleDrop = '))
  assert.match(
    drop,
    /if \(drop\?\.kind === 'refused'\) \{\s*writeFileUploadFailure\('file drop', REFUSED_DROP_REASON\);\s*return;\s*\}[\s\S]*?uploadFilesToTerminal\(/u,
  )
  assert.match(panel, /error instanceof TerminalDropRefusedError\s*\? REFUSED_DROP_REASON/u)
})
