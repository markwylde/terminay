import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import test from 'node:test'
import { build } from 'esbuild'

// Renders the real MarkdownPreview component, so the test covers exactly the
// HTML the file viewer hands to dangerouslySetInnerHTML.
const directory = await mkdtemp(join(tmpdir(), 'terminay-markdown-preview-'))
const output = join(directory, 'MarkdownPreview.cjs')
await build({
  bundle: true,
  stdin: {
    contents: [
      "export { MarkdownPreview } from './src/components/file-viewer/preview/MarkdownPreview.tsx'",
      "export { createElement } from 'react'",
      "export { renderToStaticMarkup } from 'react-dom/server'",
    ].join('\n'),
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
    loader: 'ts',
  },
  format: 'cjs',
  jsx: 'automatic',
  logLevel: 'silent',
  outfile: output,
  platform: 'node',
})
const { MarkdownPreview, createElement, renderToStaticMarkup } = createRequire(import.meta.url)(output)
test.after(async () => {
  await rm(directory, { force: true, recursive: true })
})

const README = '![logo](logo.png)\n\n[guide](docs/guide.md)\n'

function render(basePath, text = README, projectRoot) {
  return renderToStaticMarkup(createElement(MarkdownPreview, { basePath, text, projectRoot }))
}

function tag(html, name) {
  const match = html.match(new RegExp(`<${name}\\s[^>]*>`))
  assert.ok(match, `no <${name}> in ${html}`)
  return match[0]
}

function attributeNames(element) {
  return [...element.matchAll(/\s([a-z-]+)=/gi)].map((match) => match[1]).sort()
}

function attribute(element, name) {
  return element.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
}

// The attribute value the DOM hands to getAttribute.
function htmlDecode(value) {
  return value.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
}

// What the preview's click handler and the image loader see.
function openedPath(url) {
  return decodeURIComponent(new URL(htmlDecode(url)).pathname)
}

// @covers file-viewer: Markdown preview folder paths are URL data
test('a folder name cannot add attributes to a relative image or link', () => {
  const basePath = '/repo/x" style="color:red'
  const html = render(basePath)
  const img = tag(html, 'img')
  const link = tag(html, 'a')
  assert.deepEqual(attributeNames(img), ['alt', 'src'], img)
  assert.deepEqual(attributeNames(link), ['href'], link)
  assert.equal(openedPath(attribute(img, 'src')), `${basePath}/logo.png`)
  assert.equal(openedPath(attribute(link, 'href')), `${basePath}/docs/guide.md`)
})

test('a folder name cannot add markup to the preview', () => {
  const html = render('/repo/a"><b id="injected">x</b><i x="')
  assert.doesNotMatch(html, /<b[\s>]/)
  assert.doesNotMatch(html, /<i[\s>]/)
  assert.equal(openedPath(attribute(tag(html, 'img'), 'src')), '/repo/a"><b id="injected">x</b><i x="/logo.png')
})

test('URL-special characters in a folder name reach the opened path unchanged', () => {
  const basePath = '/repo/50% done #1?draft&x=<y>'
  const html = render(basePath)
  assert.equal(openedPath(attribute(tag(html, 'img'), 'src')), `${basePath}/logo.png`)
  assert.equal(openedPath(attribute(tag(html, 'a'), 'href')), `${basePath}/docs/guide.md`)
})

test('an ordinary folder resolves relative links as before', () => {
  const html = render('/home/me/project')
  assert.equal(attribute(tag(html, 'img'), 'src'), 'file:///home/me/project/logo.png')
  assert.equal(attribute(tag(html, 'a'), 'href'), 'file:///home/me/project/docs/guide.md')
})

// @covers file-viewer: Markdown preview folder paths are URL data
test('an already encoded relative link is not encoded twice', () => {
  const html = render('/home/me/my project', '[notes](my%20notes.md)\n')
  const href = attribute(tag(html, 'a'), 'href')
  assert.equal(href, 'file:///home/me/my%20project/my%20notes.md')
  assert.equal(openedPath(href), '/home/me/my project/my notes.md')
})

test('a relative link with an ampersand opens that file', () => {
  const html = render('/home/me/project', '[x](a&b.md)\n')
  assert.equal(openedPath(attribute(tag(html, 'a'), 'href')), '/home/me/project/a&b.md')
})

test('a backslash in a POSIX folder name stays part of the name', () => {
  const html = render('/home/me/a\\b', '[x](c.md)\n')
  assert.equal(openedPath(attribute(tag(html, 'a'), 'href')), '/home/me/a\\b/c.md')
})

// @covers file-viewer: Markdown preview folder paths are URL data
test('a Windows folder keeps its drive and separators', () => {
  const html = render('C:\\Users\\me\\project')
  const src = attribute(tag(html, 'img'), 'src')
  assert.equal(src, 'file:///C:/Users/me/project/logo.png')
  assert.equal(openedPath(src), '/C:/Users/me/project/logo.png')
})

test('a README at a Windows drive root keeps its drive', () => {
  const html = render('C:')
  assert.equal(attribute(tag(html, 'img'), 'src'), 'file:///C:/logo.png')
})

test('a Windows network share keeps its server and share', () => {
  const html = render('\\\\server\\share\\dir')
  const src = attribute(tag(html, 'img'), 'src')
  assert.equal(src, 'file:////server/share/dir/logo.png')
  assert.equal(openedPath(src), '//server/share/dir/logo.png')
})

test('a folder name with an unpaired surrogate still renders', () => {
  const html = render('/repo/bad\uD800name')
  assert.deepEqual(attributeNames(tag(html, 'img')), ['alt', 'src'])
})

test('a project-root-relative link and asset resolve against the project root', () => {
  const html = render('/repo/docs', '[guide](/x.md)\n\n![logo](/img/logo.png)\n', '/repo')
  assert.equal(attribute(tag(html, 'a'), 'href'), 'file:///repo/x.md')
  assert.equal(attribute(tag(html, 'img'), 'src'), 'file:///repo/img/logo.png')
  assert.equal(openedPath(attribute(tag(html, 'a'), 'href')), '/repo/x.md')
})

test('a link that climbs out of the project root is dropped', () => {
  const html = render('/repo/docs', '[x](/../outside.md)\n[y](../../outside.md)\n', '/repo')
  assert.doesNotMatch(html, /href="[.\/]/)
  assert.equal(html.match(/href="#"/g)?.length, 2)
})

test('a protocol-relative link, a fragment and a web link are left alone', () => {
  const html = render('/repo', '[a](https://example.com/a)\n[b](#top)\n[c](//example.com/b)\n', '/repo')
  assert.ok(html.includes('href="https://example.com/a"'))
  assert.ok(html.includes('href="#top"'))
  assert.ok(html.includes('href="//example.com/b"'))
})

// @covers file-viewer: Markdown preview hides HTML comments
test('HTML comments render as nothing, in block or inline position', () => {
  const html = render(
    '/repo',
    '<!-- lint pragma -->\n# Title\n\n<!--\nmulti\n\nline\n-->\n\nBefore <!-- inline --> after.\n\n- item <!-- note -->\n',
    '/repo',
  )
  assert.doesNotMatch(html, /lint pragma|multi|inline|note|&lt;!--/)
  assert.match(html, /<h1>Title<\/h1>/)
  assert.match(html, /Before\s+after\./)
  assert.match(html, /<li>item\s*<\/li>/)
})

// @covers file-viewer: Markdown preview hides HTML comments
test('text after a comment on its line is shown', () => {
  const html = render('/repo', '<!-- note --> visible\n', '/repo')
  assert.doesNotMatch(html, /note/)
  assert.match(html, /<p>\s*visible<\/p>/)
})

// @covers file-viewer: Markdown preview hides HTML comments
test('a comment in code stays code, and other raw HTML stays escaped', () => {
  const html = render(
    '/repo',
    '```html\n<!-- fenced -->\n```\n\nUse `<!-- span -->`.\n\n<b>bold</b> <!-- unclosed\n',
    '/repo',
  )
  assert.match(html, /&lt;!-- fenced --&gt;/)
  assert.match(html, /<code>&lt;!-- span --&gt;<\/code>/)
  assert.match(html, /&lt;b&gt;bold&lt;\/b&gt;/)
  assert.match(html, /&lt;!-- unclosed/)
})

// @covers file-viewer: Markdown preview hides HTML comments
test('a multi-line comment followed by text, and two comments on a line, hide cleanly', () => {
  const html = render('/repo', '<!--\npara1\n\npara2\n--> visible\n\n<!-- a --> <!-- b -->\n\nAfter.\n', '/repo')
  assert.doesNotMatch(html, /para1|para2|&lt;!|–/)
  assert.match(html, /<p>visible<\/p>/)
  assert.match(html, /<p>After\.<\/p>/)
  assert.doesNotMatch(html, /<p>\s*<\/p>/)
})
