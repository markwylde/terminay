import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { build } from 'esbuild'

// Renders the real MarkdownPreview component and drives the real click handler,
// so this covers the HTML the file viewer renders and what a click on a link
// does to the workspace window (issue #778).
const directory = await mkdtemp(join(tmpdir(), 'terminay-markdown-link-nav-'))

// A tiny stand-in for React so the component can be called directly and its
// props (including onClick) read without a DOM. It only needs useMemo and the
// automatic JSX runtime.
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

const output = join(directory, 'MarkdownPreview.mjs')
await build({
  alias: {
    react: join(directory, 'react.mjs'),
    'react/jsx-runtime': join(directory, 'jsx-runtime.mjs'),
  },
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  logLevel: 'silent',
  outfile: output,
  platform: 'node',
  stdin: {
    contents: "export { MarkdownPreview } from './src/components/file-viewer/preview/MarkdownPreview.tsx'",
    loader: 'ts',
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
})
const { MarkdownPreview } = await import(pathToFileURL(output).href)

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

function render(props) {
  return MarkdownPreview(props).props.dangerouslySetInnerHTML.__html
}

function htmlDecode(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

function firstHref(html) {
  const match = html.match(/<a\s[^>]*href="([^"]*)"/)
  assert.ok(match, `no <a href> in ${html}`)
  return htmlDecode(match[1])
}

// What the DOM does when a link inside the preview is activated. `handler` is
// the element's `onClick` or `onAuxClick`.
function activate(handler, href, localLinks = true, button = 0) {
  const element = new FakeElement()
  element.closest = () => ({ getAttribute: () => href })
  const event = {
    button,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    target: element,
  }
  const props = MarkdownPreview({ basePath: '/repo', localLinks, projectRoot: '/repo', text: '' }).props
  props[handler](event)
  return event
}

function click(href, localLinks = true) {
  return activate('onClick', href, localLinks, 0)
}

function auxClick(href, localLinks = true) {
  return activate('onAuxClick', href, localLinks, 1)
}

function rightClick(href, localLinks = true) {
  return activate('onAuxClick', href, localLinks, 2)
}

function reset() {
  dispatched.length = 0
  opened.length = 0
}

test('a project-root-relative Markdown link opens the file and never navigates the workspace', () => {
  reset()
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[guide](/docs/x.md)\n' })
  const event = click(firstHref(html))
  assert.equal(event.defaultPrevented, true, 'the workspace must not navigate to /docs/x.md')
  assert.deepEqual(
    dispatched.map((entry) => entry.detail.path),
    ['/repo/docs/x.md'],
  )
})

test('a relative Markdown link still opens the neighbouring file', () => {
  reset()
  const html = render({ basePath: '/repo/docs', projectRoot: '/repo', text: '[guide](x.md)\n' })
  const event = click(firstHref(html))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(
    dispatched.map((entry) => entry.detail.path),
    ['/repo/docs/x.md'],
  )
})

test('an external Markdown link opens externally and never navigates the workspace', () => {
  reset()
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[x](https://example.com/a)\n' })
  const event = click(firstHref(html))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(opened, ['https://example.com/a'])
})

test('any other Markdown link is ignored without navigating the workspace', () => {
  reset()
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[mail](mailto:a@b.test)\n' })
  const event = click(firstHref(html))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(dispatched, [])
  assert.deepEqual(opened, [])
})

test('a fragment link stays inside the preview document', () => {
  reset()
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[top](#top)\n' })
  const event = click(firstHref(html))
  assert.equal(event.defaultPrevented, false)
})

test('an empty Markdown link is intercepted so the workspace cannot reload', () => {
  reset()
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[x]()\n' })
  const event = click(firstHref(html))
  assert.equal(event.defaultPrevented, true, 'an empty href resolves to the document URL')
  assert.deepEqual(opened, [])
})

test('a credentialed Markdown link opens nothing and never navigates the workspace', () => {
  reset()
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[x](https://user:secret@example.com/a)\n' })
  const event = click(firstHref(html))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(opened, [])
})

test('a grant tab (localLinks off) intercepts a link without opening a sibling file', () => {
  reset()
  const event = click('/repo/docs/x.md', false)
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(dispatched, [])
})

test('a link that climbs out of the project root opens nothing', () => {
  reset()
  const html = render({ basePath: '/repo/docs', projectRoot: '/repo', text: '[x](/../outside.md)\n' })
  assert.match(html, /href="#"/)
  const event = click('#')
  assert.equal(event.defaultPrevented, false)
  assert.deepEqual(dispatched, [])
  assert.deepEqual(opened, [])
})

test('an encoded-separator climb is resolved and dropped, not smuggled through', () => {
  reset()
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[x](/..%2F..%2Fetc%2Fpasswd)\n' })
  assert.match(html, /href="#"/)
  assert.deepEqual(dispatched, [])
})

test('a link to the project root itself opens nothing', () => {
  reset()
  const html = render({ basePath: '/repo/docs', projectRoot: '/repo', text: '[x](/)\n' })
  assert.match(html, /href="#"/)
})

test('a grant tab drops a neighbouring image and makes its link inert', () => {
  reset()
  const html = render({ basePath: '/repo/docs', localLinks: false, projectRoot: '/repo', text: '![x](logo.png)\n[y](y.md)\n' })
  assert.doesNotMatch(html, /src=/)
  assert.match(html, /href="#"/)
})

test('a right-click does not open a link', () => {
  reset()
  const http = rightClick('https://example.com/a')
  assert.equal(http.defaultPrevented, false)
  assert.deepEqual(opened, [])
  const file = rightClick('/repo/docs/x.md')
  assert.equal(file.defaultPrevented, false)
  assert.deepEqual(dispatched, [])
})

test('a fragment on a file link is dropped when the file opens', () => {
  reset()
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[x](/docs/x.md#install)\n' })
  const event = click(firstHref(html))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(
    dispatched.map((entry) => entry.detail.path),
    ['/repo/docs/x.md'],
  )
})

test('a protocol-relative link is ignored without navigating the workspace', () => {
  reset()
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[x](//example.com/b)\n' })
  const event = click(firstHref(html))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(dispatched, [])
  assert.deepEqual(opened, [])
})

test('a middle-click is intercepted like a left click', () => {
  reset()
  const event = auxClick('/repo/docs/x.md')
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(
    dispatched.map((entry) => entry.detail.path),
    [],
  )
  const html = render({ basePath: '/repo', projectRoot: '/repo', text: '[guide](/docs/x.md)\n' })
  const routed = auxClick(firstHref(html))
  assert.equal(routed.defaultPrevented, true)
  assert.deepEqual(
    dispatched.map((entry) => entry.detail.path),
    ['/repo/docs/x.md'],
  )
})
