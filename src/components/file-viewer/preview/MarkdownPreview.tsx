import hljs from 'highlight.js/lib/common'
import MarkdownIt, {
  type MarkdownIt as MarkdownItInstance,
  type RendererRule,
  type StateCore,
  type Token,
} from 'markdown-it'
import { type MouseEvent, useMemo } from 'react'
import { openExternalUrl } from '../../../host/nativeActions'
import {
  IMAGE_DIMENSION,
  IMG_TAG_AT_START,
  readImgAttributes,
} from '../htmlImageTag'

const { escapeHtml } = new MarkdownIt().utils

function taskListPlugin(md: MarkdownItInstance) {
  md.core.ruler.after('inline', 'task_list_items', (state: StateCore) => {
    for (let index = 2; index < state.tokens.length; index += 1) {
      const token = state.tokens[index]
      const previousToken = state.tokens[index - 1]
      const listItemToken = state.tokens[index - 2]

      if (
        token.type !== 'inline' ||
        previousToken.type !== 'paragraph_open' ||
        listItemToken.type !== 'list_item_open' ||
        !token.children
      ) {
        continue
      }

      const taskMarkerMatch = token.content.match(/^\[( |x|X)?\]\s*/)

      if (!taskMarkerMatch) {
        continue
      }

      const isChecked = taskMarkerMatch[1]?.toLowerCase() === 'x'
      const checkboxToken = new state.Token('html_inline', '', 0)
      checkboxToken.content = `<input class="file-preview-markdown__task-checkbox" type="checkbox" disabled${isChecked ? ' checked' : ''}>`

      token.content = token.content.slice(taskMarkerMatch[0].length)
      token.children.unshift(checkboxToken)

      const firstTextToken = token.children.find((child: Token) => child.type === 'text')

      if (firstTextToken?.content.startsWith(taskMarkerMatch[0])) {
        firstTextToken.content = firstTextToken.content.slice(taskMarkerMatch[0].length)
      }

      listItemToken.attrJoin('class', 'file-preview-markdown__task-list-item')
    }
  })
}

function tableWrapPlugin(md: MarkdownItInstance) {
  const renderToken: RendererRule = (tokens, index, options, _env, self) =>
    self.renderToken(tokens, index, options)
  const renderTableOpen = md.renderer.rules.table_open ?? renderToken
  const renderTableClose = md.renderer.rules.table_close ?? renderToken

  md.renderer.rules.table_open = (tokens, index, options, env, self) =>
    `<div class="file-preview-markdown__table-wrap">${renderTableOpen(tokens, index, options, env, self)}`

  md.renderer.rules.table_close = (tokens, index, options, env, self) =>
    `${renderTableClose(tokens, index, options, env, self)}</div>`
}

function highlightCode(code: string, language: string): string {
  if (language && hljs.getLanguage(language)) {
    try {
      const highlighted = hljs.highlight(code, { language, ignoreIllegals: true }).value
      return `<pre><code class="hljs language-${escapeHtml(language)}">${highlighted}</code></pre>`
    } catch {
      // Fall through to the escaped, unhighlighted output below.
    }
  }

  return `<pre><code class="hljs">${escapeHtml(code)}</code></pre>`
}

const HTML_COMMENT = /^<!--(?:-?>|[\s\S]*?-->)/
const HTML_COMMENTS = /<!--(?:-?>|[\s\S]*?-->)/g

/**
 * A browser, and GitHub, render an HTML comment as nothing. With `html: false`
 * markdown-it would print it as text, so comments are consumed here and emit
 * nothing; every other piece of raw HTML keeps the escaped rendering.
 */
function htmlCommentPlugin(md: MarkdownItInstance) {
  md.block.ruler.before(
    'html_block',
    'html_comment',
    (state, startLine, endLine, silent) => {
      if (state.sCount[startLine] - state.blkIndent >= 4) return false
      const start = state.bMarks[startLine] + state.tShift[startLine]
      const comment = HTML_COMMENT.exec(state.src.slice(start))
      if (!comment) return false
      const end = start + comment[0].length
      let line = startLine
      while (line < endLine - 1 && state.eMarks[line] < end) line += 1
      if (state.eMarks[line] < end) return false
      const rest = state.src.slice(end, state.eMarks[line])
      const onlyComments = rest.replace(HTML_COMMENTS, '').trim() === ''
      // Text after a one-line comment is a paragraph, where the inline rule
      // hides the comment and keeps the text.
      if (!onlyComments && line === startLine) return false
      if (silent) return true
      if (onlyComments) {
        state.line = line + 1
        return true
      }
      // Text after a multi-line comment starts its closing line again from
      // there, so it renders.
      state.bMarks[line] = end
      state.tShift[line] = rest.length - rest.trimStart().length
      state.sCount[line] = state.blkIndent
      state.line = line
      return true
    },
    { alt: ['paragraph', 'reference', 'blockquote'] },
  )
  md.inline.ruler.before('html_inline', 'html_comment', (state) => {
    if (!state.src.startsWith('<!--', state.pos)) return false
    const comment = HTML_COMMENT.exec(state.src.slice(state.pos, state.posMax))
    if (!comment) return false
    state.pos += comment[0].length
    return true
  })
}

const HTML_IMAGE_ATTRIBUTES = ['src', 'alt', 'title', 'width', 'height'] as const

/**
 * READMEs size and place images with raw `<img>` tags. With `html: false`
 * every other piece of raw HTML stays escaped, so this rule reads only an
 * `<img>` tag, keeps only its `src`, `alt`, `title`, `width` and `height`,
 * and renders it escaped. Its `src` passes the same link check as a Markdown
 * image's, and then the same local-path resolution in `normalizePreviewUrls`.
 * A custom token, because markdown-it's `image` takes `alt` from children.
 */
function htmlImagePlugin(md: MarkdownItInstance) {
  md.inline.ruler.before('html_inline', 'html_img', (state, silent) => {
    if (state.src.charCodeAt(state.pos) !== 0x3c /* < */) return false
    const tag = IMG_TAG_AT_START.exec(state.src.slice(state.pos, state.posMax))
    if (!tag) return false
    if (!silent) {
      const attributes = new Map<string, string>()
      // The first of a repeated attribute is the one a browser uses, even
      // when it is unusable and a later one is not.
      const seen = new Set<string>()
      for (const { name, value } of readImgAttributes(tag[0])) {
        if (seen.has(name)) continue
        seen.add(name)
        if (!(HTML_IMAGE_ATTRIBUTES as readonly string[]).includes(name)) continue
        if ((name === 'width' || name === 'height') && !IMAGE_DIMENSION.test(value)) continue
        if (name === 'src') {
          const url = md.normalizeLink(value.trim())
          if (!value.trim() || !md.validateLink(url)) continue
          attributes.set(name, url)
          continue
        }
        attributes.set(name, value)
      }
      // A tag with no usable source shows nothing, not a broken image.
      if (!attributes.has('src')) {
        state.pos += tag[0].length
        return true
      }
      const token = state.push('html_img', 'img', 0)
      token.attrs = HTML_IMAGE_ATTRIBUTES.flatMap((name) =>
        attributes.has(name) ? [[name, attributes.get(name) ?? '']] : [],
      )
    }
    state.pos += tag[0].length
    return true
  })
  // A paragraph left empty by a tag that showed nothing is not drawn.
  md.core.ruler.after('inline', 'html_img_empty', (state) => {
    state.tokens = state.tokens.filter((token, index, tokens) => {
      const empty = (inline: (typeof tokens)[number] | undefined) =>
        inline?.type === 'inline' && inline.content !== '' && inline.children?.length === 0
      if (token.type === 'paragraph_open') return !empty(tokens[index + 1])
      if (token.type === 'inline') return !empty(token) || tokens[index - 1]?.type !== 'paragraph_open'
      if (token.type === 'paragraph_close') return !empty(tokens[index - 1])
      return true
    })
  })
  md.renderer.rules.html_img = (tokens, index) =>
    `<img${(tokens[index].attrs ?? [])
      .map(([name, value]) => ` ${name}="${escapeHtml(String(value))}"`)
      .join('')}>`
}

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: true,
  highlight: highlightCode,
})
  .use(taskListPlugin)
  .use(tableWrapPlugin)
  .use(htmlCommentPlugin)
  .use(htmlImagePlugin)

type MarkdownPreviewProps = {
  basePath: string
  /** Relative links and images open or load the file's neighbours. A grant
   * tab reaches only its own file, so it turns this off (ADR-0160). */
  localLinks?: boolean
  /** The panel's project (folder) root. A link that begins with `/` resolves
   * against it, as GitHub renders a README, instead of against the app origin.
   * Defaults to the file's folder when a caller does not know it. */
  projectRoot?: string
  text: string
}

const WINDOWS_DRIVE_PATH = /^([a-z]:)(?:[\\/]|$)/i
const WINDOWS_SHARE_PATH = /^\\\\/
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

function encodeSegment(segment: string): string {
  // encodeURIComponent throws on an unpaired surrogate, which NTFS allows.
  return encodeURIComponent(segment.replace(LONE_SURROGATE, '�'))
}

/** The folder as a `file://` URL path ending in `/`. Every segment is
 * percent-encoded, so no character in a folder name can end the attribute,
 * add markup, or turn into a URL query or fragment. `\` separates segments
 * only on a Windows drive or share path; elsewhere it is part of a name. */
function folderUrlPath(basePath: string): string {
  const drive = basePath.match(WINDOWS_DRIVE_PATH)?.[1]
  const share = !drive && WINDOWS_SHARE_PATH.test(basePath)
  const rest = drive ? basePath.slice(drive.length) : basePath
  const segments = rest
    .split(drive || share ? /[\\/]/ : '/')
    .filter(Boolean)
    .map(encodeSegment)
  const root = drive ? `/${drive}/` : share ? '//' : '/'
  return `${root}${segments.map((segment) => `${segment}/`).join('')}`
}

function htmlUnescapeAttribute(value: string): string {
  // Decode the HTML entities markdown-it's renderer produced, in an order that
  // does not double-decode `&amp;lt;`, so the reference is the real URL value.
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** A path's segments with `.`/`..` applied and percent-encoding decoded, so a
 * smuggled `%2F` separator or `%2e%2e` climb is resolved the way the click
 * handler and the file gateway will read it. A macOS `/private` alias is
 * dropped so an aliased project root still matches. */
function pathSegments(path: string): string[] {
  const comparable = path.replace(/\\/g, '/')
  const decoded = safeDecode(
    comparable.startsWith('/private/') ? comparable.slice('/private'.length) : comparable,
  )
  const segments: string[] = []
  for (const segment of decoded.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      segments.pop()
      continue
    }
    segments.push(segment)
  }
  return segments
}

/** True when `candidatePath` names something strictly inside `rootPath` (a
 * file, not the root folder itself). Any climb above the root is false. */
function withinProject(candidatePath: string, rootPath: string): boolean {
  const root = pathSegments(rootPath)
  const candidate = pathSegments(candidatePath)
  if (candidate.length <= root.length) return false
  return root.every((segment, index) => {
    const other = candidate[index]
    return /^[a-z]:$/i.test(segment)
      ? other.toLowerCase() === segment.toLowerCase()
      : other === segment
  })
}

/** Rewrite a preview's `src`/`href` to `file://` URLs: a relative reference
 * resolves against the file's folder, a leading `/` against the project root
 * (as GitHub renders a README). A reference the browser can address itself (a
 * scheme, a fragment, or `//host`) is left as it is. A reference that leaves
 * the project is dropped, so the app's own origin is never addressed; when
 * local links are off (a grant tab, ADR-0160) a project reference is dropped
 * too, because its neighbouring file is not reachable (issue #778). */
function normalizePreviewUrls(
  html: string,
  basePath: string,
  projectRoot: string,
  allowLocal: boolean,
): string {
  const rootPath = folderUrlPath(projectRoot)
  const rootUrl = `file://${rootPath}`
  const folderUrl = `file://${folderUrlPath(basePath)}`
  return html.replace(
    /(src|href)="([^"]+)"/gi,
    (match, attribute: string, value: string) => {
      if (/^[a-z][a-z\d+.-]*:/i.test(value) || value.startsWith('#') || value.startsWith('//')) {
        return match
      }
      const isLink = attribute.toLowerCase() === 'href'
      // A dropped reference keeps the link's role as an inert fragment, but an
      // asset is removed outright so the browser cannot fetch it from the
      // application's own origin.
      const dropped = isLink ? `${attribute}="#"` : ''
      const reference = htmlUnescapeAttribute(value)
      // A leading `/` is project-root-relative, not filesystem-root-relative, so
      // resolve it as if the root were the base and strip the slash.
      const rootRelative = reference.startsWith('/')
      let resolved: URL
      try {
        resolved = new URL(rootRelative ? reference.slice(1) : reference, rootRelative ? rootUrl : folderUrl)
      } catch {
        return dropped
      }
      if (resolved.protocol !== 'file:' || !withinProject(resolved.pathname, rootPath) || !allowLocal) {
        return dropped
      }
      return `${attribute}="${escapeHtml(resolved.href)}"`
    },
  )
}

function normalizeTaskListMarkers(text: string): string {
  return text.replace(/^([ \t]{0,3}[*+-])\s*\[( |x|X)?\]/gm, (_match, bullet, checkedMarker = ' ') => {
    const normalizedMarker = checkedMarker.toLowerCase() === 'x' ? 'x' : ' '
    return `${bullet} [${normalizedMarker}]`
  })
}

function handlePreviewClick(event: MouseEvent<HTMLElement>, localLinks: boolean) {
  // A primary or middle click only: a secondary (right) click must not open a
  // link, and must leave the context menu alone.
  if (event.button !== 0 && event.button !== 1) {
    return
  }

  if (!(event.target instanceof Element)) {
    return
  }

  const anchor = event.target.closest('a')
  const href = anchor?.getAttribute('href')

  if (!href || href.startsWith('#')) {
    return
  }

  // A preview must never navigate the workspace: intercept every other link and
  // hand it to the app, or ignore it (issue #778). The fragment link above is
  // the only one the document itself should follow.
  event.preventDefault()

  if (/^https?:/i.test(href)) {
    void openExternalUrl(href)
    return
  }

  if (!localLinks || !href.startsWith('file://')) {
    return
  }

  try {
    const filePath = decodeURIComponent(new URL(href).pathname)
    window.dispatchEvent(new CustomEvent('terminay-open-file', { detail: { path: filePath } }))
  } catch {
    // Ignore malformed file URLs.
  }
}

export function MarkdownPreview({
  basePath,
  localLinks = true,
  projectRoot = basePath,
  text,
}: MarkdownPreviewProps) {
  const html = useMemo(() => {
    const rendered = markdown.render(normalizeTaskListMarkers(text))
    return normalizePreviewUrls(rendered, basePath, projectRoot, localLinks)
  }, [basePath, localLinks, projectRoot, text])

  return (
    <article
      className="file-preview-markdown"
      onClick={(event) => handlePreviewClick(event, localLinks)}
      onAuxClick={(event) => handlePreviewClick(event, localLinks)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
