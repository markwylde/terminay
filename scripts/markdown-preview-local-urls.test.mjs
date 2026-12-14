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

// @covers file-viewer: Markdown preview renders HTML images
test('an HTML image tag renders as an image resolved against the file folder', () => {
  const basePath = '/repo/docs/guide'
  for (const text of [
    '<img src="shot.png" width="400" />\n',
    '<img src="shot.png" width="400">\n',
    'Built with <img src="shot.png" width="400"> by us.\n',
  ]) {
    const html = render(basePath, text, '/repo')
    assert.doesNotMatch(html, /&lt;img/, text)
    const img = tag(html, 'img')
    assert.equal(openedPath(attribute(img, 'src')), `${basePath}/shot.png`, text)
    assert.equal(attribute(img, 'width'), '400', text)
  }
})

// @covers file-viewer: Markdown preview HTML image attributes
test('an HTML image keeps alt, title, width and height, and a web source as written', () => {
  const html = render(
    '/repo',
    '<img src="https://example.com/a.png?x=1&amp;y=2" alt="A &quot;b&quot;" title="T" width="40" height=\'20\'>\n',
    '/repo',
  )
  const img = tag(html, 'img')
  assert.deepEqual(attributeNames(img), ['alt', 'height', 'src', 'title', 'width'], img)
  assert.equal(htmlDecode(attribute(img, 'src')), 'https://example.com/a.png?x=1&y=2')
  assert.equal(htmlDecode(attribute(img, 'alt')), 'A "b"')
  assert.equal(attribute(img, 'title'), 'T')
  assert.equal(attribute(img, 'height'), '20')
})

// @covers file-viewer: Markdown preview HTML image attributes
// @covers file-viewer: Markdown preview renders HTML images
test('an HTML image cannot add script, style or unsafe sources to the preview', () => {
  const html = render(
    '/repo',
    '<img src="a.png" onerror="alert(1)" style="position:fixed" width="40px;x" />\n\n<img src="javascript:alert(1)" alt="x">\n\n<img src="../../etc/passwd.png">\n',
    '/repo',
  )
  assert.doesNotMatch(html, /onerror|style=|javascript:|passwd/)
  const img = tag(html, 'img')
  assert.deepEqual(attributeNames(img), ['src'], img)
})

// @covers file-viewer: Markdown preview renders HTML images
test('an HTML image tag in code stays code, and other tags stay escaped', () => {
  const html = render('/repo', '`<img src="a.png">`\n\n<b>bold</b> <img src="b.png">\n', '/repo')
  assert.match(html, /<code>&lt;img src=&quot;a.png&quot;&gt;<\/code>/)
  assert.match(html, /&lt;b&gt;bold&lt;\/b&gt;/)
  assert.equal(html.match(/<img\s/g)?.length, 1, html)
})

// @covers file-viewer: Markdown preview renders HTML images
test('an HTML image with no usable source renders nothing', () => {
  for (const text of [
    '<img alt="none">\n',
    '<img src="&#106;avascript:alert(1)" alt="x">\n',
    '<img src="  " alt="x">\n',
  ]) {
    const html = render('/repo', text, '/repo')
    assert.doesNotMatch(html, /<img|&lt;img|javascript/i, text)
    assert.doesNotMatch(html, /<p>\s*<\/p>/, `${text} leaves no empty paragraph`)
  }
  assert.match(render('/repo', 'Before <img alt="none"> after.\n', '/repo'), /<p>Before\s+after\.<\/p>/)
})

// @covers file-viewer: Markdown preview HTML image attributes
test('the first of a repeated HTML image attribute wins, even when unusable', () => {
  const unsafe = render('/repo', '<img src="javascript:alert(1)" src="safe.png" alt="x">\n', '/repo')
  assert.doesNotMatch(unsafe, /<img|safe\.png/)
  const img = tag(render('/repo', '<img src="a.png" width="40px" width="80" alt="x">\n', '/repo'), 'img')
  assert.equal(attribute(img, 'width'), undefined)
})

// @covers file-viewer: Markdown preview HTML image attributes
test('an HTML image closed by / after an unquoted value keeps its source and size', () => {
  const img = tag(render('/repo', '<img src=a.png width=40/>\n', '/repo'), 'img')
  assert.equal(openedPath(attribute(img, 'src')), '/repo/a.png')
  assert.equal(attribute(img, 'width'), '40')
})

// @covers file-viewer: Markdown preview renders HTML images
test('an HTML image resolves from the project root and never leaves the project', () => {
  const html = render('/repo/docs', '<img src="/img/logo.png" alt="root">\n\n<img src="../../outside.png" alt="out">\n', '/repo')
  const root = html.match(/<img[^>]*alt="root"[^>]*>/)?.[0] ?? ''
  assert.equal(openedPath(attribute(root, 'src')), '/repo/img/logo.png')
  const out = html.match(/<img[^>]*alt="out"[^>]*>/)?.[0] ?? ''
  assert.ok(out, html)
  assert.equal(attribute(out, 'src'), undefined, out)
})

// @covers file-viewer: Markdown preview renders HTML images
test('a grant tab preview loads no local HTML image', () => {
  const html = renderToStaticMarkup(
    createElement(MarkdownPreview, {
      basePath: '/repo',
      text: '<img src="shot.png" alt="local">\n\n<img src="https://example.com/a.png" alt="web">\n',
      projectRoot: '/repo',
      localLinks: false,
    }),
  )
  assert.doesNotMatch(html, /shot\.png/)
  assert.match(html, /src="https:\/\/example\.com\/a\.png"/)
})

// @covers file-viewer: Markdown preview HTML image attributes
test('an HTML image keeps a percentage width, unquoted values and an uppercase name', () => {
  const html = render('/repo', '<IMG SRC=shot.png WIDTH=50% alt=Shot>\n', '/repo')
  const img = tag(html, 'img')
  assert.equal(attribute(img, 'width'), '50%')
  assert.equal(attribute(img, 'alt'), 'Shot')
  assert.equal(openedPath(attribute(img, 'src')), '/repo/shot.png')
})

// @covers file-viewer: Markdown preview renders HTML images
test('an HTML image tag in a fenced code block stays code, next to a hidden comment', () => {
  const html = render('/repo', '<!-- hidden -->\n\n```html\n<img src="a.png">\n```\n', '/repo')
  assert.doesNotMatch(html, /<img\s|hidden/)
  assert.match(html, /<code[^>]*>.*hljs-name">img</s)
})
