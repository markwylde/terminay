import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import { build } from 'esbuild'

// Renders the real TaskRow and drives the real row click handling, so this
// covers exactly the HTML a task surface renders for a label and what a click
// on a link inside it does to the workspace window (issue #1035).
const directory = await mkdtemp(join(tmpdir(), 'terminay-task-label-links-'))

// A tiny stand-in for React: the JSX runtime returns `{ type, props }` and the
// component is called directly, so its props (including onClick) can be read
// without a DOM. TaskRow itself uses no hooks.
await writeFile(join(directory, 'react.mjs'), 'export function useMemo(factory) { return factory() }\n')
await writeFile(
  join(directory, 'jsx-runtime.mjs'),
  [
    'export function jsx(type, props) { return { type, props } }',
    'export const jsxs = jsx',
    'export const Fragment = Symbol.for("terminay.test.fragment")',
    '',
  ].join('\n'),
)
// The task view imports a few design-system parts and one icon; TaskRow does
// not, so they are stubbed to keep the bundle to the code under test.
await writeFile(
  join(directory, 'design-system.mjs'),
  [
    'const stub = () => null',
    'export const FilterStrip = stub',
    'export const Search = stub',
    'export const Icon = stub',
    'export const MenuButton = stub',
    '',
  ].join('\n'),
)
await writeFile(join(directory, 'lucide-react.mjs'), 'export const ChevronDown = () => null\n')

const output = join(directory, 'taskView.mjs')
await build({
  alias: {
    react: join(directory, 'react.mjs'),
    'react/jsx-runtime': join(directory, 'jsx-runtime.mjs'),
    '@terminay/design-system': join(directory, 'design-system.mjs'),
    'lucide-react': join(directory, 'lucide-react.mjs'),
  },
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  logLevel: 'silent',
  outfile: output,
  platform: 'node',
  stdin: {
    contents: "export { TaskRow } from './src/components/file-viewer/tasks/taskView.tsx'",
    loader: 'ts',
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
})
const { TaskRow } = await import(pathToFileURL(output).href)

test.after(async () => {
  await rm(directory, { force: true, recursive: true })
})

// The browser globals the handler reaches for. `Element` lets the handler's
// instanceof check pass over the synthetic target; `window` records what the
// handler does with a resolved link.
class FakeElement {}
class FakeCustomEvent {
  constructor(type, init) {
    this.type = type
    this.detail = init?.detail
  }
}
globalThis.Element = FakeElement
globalThis.CustomEvent = FakeCustomEvent
const dispatched = []
const opened = []
globalThis.window = {
  dispatchEvent(event) {
    dispatched.push(event)
  },
  open(url) {
    opened.push(url)
  },
}

const TASK = { id: 't1', label: '', checked: false, depth: 0, lineNumber: 1, completedInDiff: false }

function rowFor(label, options = {}) {
  return TaskRow({ task: { ...TASK, label }, ...options })
}

// The label element TaskRow renders: for a folder task it sits inside the
// open-file button, for a single-file task it is the row's second child.
function labelElement(row) {
  const second = row.props.children[1]
  return second.type === 'button' ? second.props.children : second
}

function htmlDecode(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

function firstHref(row) {
  const html = labelElement(row).props.dangerouslySetInnerHTML.__html
  const match = html.match(/<a\s[^>]*href="([^"]*)"/)
  assert.ok(match, `no <a href> in ${html}`)
  return htmlDecode(match[1])
}

// What the DOM does when a link inside the label is activated. `handler` is the
// row's `onClick` or `onAuxClick`; a missing handler is exactly the bug.
function activate(handler, href, { button = 0, ...modifiers } = {}) {
  const element = new FakeElement()
  element.closest = () => ({ getAttribute: () => href })
  const event = {
    button,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    target: element,
    ...modifiers,
  }
  if (typeof handler === 'function') {
    handler(event)
  }
  return event
}

function reset() {
  dispatched.length = 0
  opened.length = 0
}

// An activation event whose target reports a link (`href`) or plain text
// (`href === null`), so the button's open-file guard can be exercised.
function activationEvent({ href = null, button = 0, ...modifiers } = {}) {
  const element = new FakeElement()
  element.closest = (selector) =>
    selector === 'a' && href !== null ? { getAttribute: () => href } : null
  return {
    button,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    target: element,
    ...modifiers,
  }
}

// @covers file-explorer-and-folder-tabs: Markdown task surfaces
test('a link in a task label never navigates the workspace and opens externally', () => {
  reset()
  const row = rowFor('see https://example.com/x')
  assert.equal(typeof row.props.onClick, 'function', 'the task row must intercept link clicks (issue #1035)')
  const event = activate(row.props.onClick, firstHref(row))
  assert.equal(event.defaultPrevented, true, 'the workspace must not navigate to https://example.com/x')
  assert.deepEqual(opened, ['https://example.com/x'])
})

test('a Markdown link in a task label opens externally and never navigates the workspace', () => {
  reset()
  const row = rowFor('[the docs](https://example.com/docs)')
  const event = activate(row.props.onClick, firstHref(row))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(opened, ['https://example.com/docs'])
})

test('a relative link in a task label is ignored without navigating the workspace', () => {
  reset()
  const row = rowFor('[guide](docs/x.md)')
  const event = activate(row.props.onClick, firstHref(row))
  assert.equal(event.defaultPrevented, true, 'the workspace must not navigate to docs/x.md')
  assert.deepEqual(dispatched, [])
  assert.deepEqual(opened, [])
})

test('a credentialed link in a task label opens nothing and never navigates the workspace', () => {
  reset()
  const row = rowFor('[x](https://user:secret@example.com/a)')
  const event = activate(row.props.onClick, firstHref(row))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(opened, [])
})

test('an empty link in a task label is intercepted so the workspace cannot reload', () => {
  reset()
  const row = rowFor('[x]()')
  const event = activate(row.props.onClick, firstHref(row))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(dispatched, [])
  assert.deepEqual(opened, [])
})

test('a fragment link in a task label is intercepted so the location cannot change', () => {
  reset()
  const row = rowFor('[top](#top)')
  const event = activate(row.props.onClick, firstHref(row))
  assert.equal(event.defaultPrevented, true)
})

test('a folder task label (inside the open-file button) still intercepts its link', () => {
  reset()
  const row = rowFor('see https://example.com/from-folder', {
    documentPath: '/repo/notes/TASKS.md',
    onOpenFile: () => {},
  })
  const event = activate(row.props.onClick, firstHref(row))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(opened, ['https://example.com/from-folder'])
})

test('a middle-click on a task label link is intercepted like a left click', () => {
  reset()
  const row = rowFor('see https://example.com/x')
  const event = activate(row.props.onAuxClick, firstHref(row), { button: 1 })
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(opened, ['https://example.com/x'])
})

test('a modifier-click on a task label link is intercepted like a plain click', () => {
  reset()
  const row = rowFor('see https://example.com/x')
  const event = activate(row.props.onClick, firstHref(row), { ctrlKey: true, metaKey: true, shiftKey: true })
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(opened, ['https://example.com/x'])
})

test('a right-click on a task label link opens no link and leaves the menu alone', () => {
  reset()
  const row = rowFor('see https://example.com/x')
  assert.equal(typeof row.props.onAuxClick, 'function', 'the task row must handle an auxiliary click')
  const event = activate(row.props.onAuxClick, firstHref(row), { button: 2 })
  assert.equal(event.defaultPrevented, false)
  assert.deepEqual(opened, [])
})

// A folder task label sits inside the button whose open-file gesture is a
// double-click (as with the folder file header). A link activation is the
// link's action and must never also open the document.
function folderRow(label) {
  const openedDocuments = []
  const row = rowFor(label, {
    documentPath: '/repo/notes/TASKS.md',
    onOpenFile: (path) => openedDocuments.push(path),
  })
  return { row, openedDocuments }
}

function openGesture(row) {
  const button = row.props.children[1]
  assert.equal(button.type, 'button', 'a folder task label is inside the open-file button')
  return button.props.onDoubleClick
}

test('a link in a folder task opens the link and does not open the document', () => {
  reset()
  const { row, openedDocuments } = folderRow('see https://example.com/x')
  const event = activate(row.props.onClick, firstHref(row))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(opened, ['https://example.com/x'])
  assert.deepEqual(openedDocuments, [])
})

test('the open gesture on a link in a folder task does not open the document', () => {
  reset()
  const { row, openedDocuments } = folderRow('see https://example.com/x')
  const handler = openGesture(row)
  assert.equal(typeof handler, 'function')
  handler(activationEvent({ href: firstHref(row) }))
  assert.deepEqual(openedDocuments, [])
})

test('the open gesture on plain folder task label text still opens the document', () => {
  reset()
  const { row, openedDocuments } = folderRow('a plain label')
  const handler = openGesture(row)
  assert.equal(typeof handler, 'function')
  handler(activationEvent())
  assert.deepEqual(openedDocuments, ['/repo/notes/TASKS.md'])
})
