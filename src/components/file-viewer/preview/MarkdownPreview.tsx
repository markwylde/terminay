import hljs from 'highlight.js/lib/common'
import MarkdownIt, {
  type MarkdownIt as MarkdownItInstance,
  type RendererRule,
  type StateCore,
  type Token,
} from 'markdown-it'
import { type MouseEvent, useMemo } from 'react'
import { openExternalUrl } from '../../../host/nativeActions'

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

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: true,
  highlight: highlightCode,
})
  .use(taskListPlugin)
  .use(tableWrapPlugin)

type MarkdownPreviewProps = {
  basePath: string
  /** Relative links and images open or load the file's neighbours. A grant
   * tab reaches only its own file, so it turns this off (ADR-0160). */
  localLinks?: boolean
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

function normalizeRelativeUrls(html: string, basePath: string): string {
  const folder = escapeHtml(folderUrlPath(basePath))
  // markdown-it has already percent-encoded and HTML-escaped the relative part.
  return html.replace(/(src|href)="(?![a-z]+:|#|\/)([^"]+)"/gi, (_match, attribute, relativePath) => {
    return `${attribute}="file://${folder}${relativePath.replace(/\/{2,}/g, '/')}"`
  })
}

function normalizeTaskListMarkers(text: string): string {
  return text.replace(/^([ \t]{0,3}[*+-])\s*\[( |x|X)?\]/gm, (_match, bullet, checkedMarker = ' ') => {
    const normalizedMarker = checkedMarker.toLowerCase() === 'x' ? 'x' : ' '
    return `${bullet} [${normalizedMarker}]`
  })
}

function handlePreviewClick(event: MouseEvent<HTMLElement>, localLinks: boolean) {
  if (!(event.target instanceof Element)) {
    return
  }

  const anchor = event.target.closest('a')
  const href = anchor?.getAttribute('href')

  if (!href || href.startsWith('#')) {
    return
  }

	if (/^https?:/i.test(href)) {
		event.preventDefault()
		void openExternalUrl(href)
    return
  }

  if (!localLinks) {
    event.preventDefault()
    return
  }

  if (href.startsWith('file://')) {
    event.preventDefault()
    try {
      const filePath = decodeURIComponent(new URL(href).pathname)
      window.dispatchEvent(new CustomEvent('terminay-open-file', { detail: { path: filePath } }))
    } catch {
      // Ignore malformed file URLs.
    }
  }
}

export function MarkdownPreview({ basePath, localLinks = true, text }: MarkdownPreviewProps) {
  const html = useMemo(() => {
    const rendered = markdown.render(normalizeTaskListMarkers(text))
    return localLinks ? normalizeRelativeUrls(rendered, basePath) : rendered
  }, [basePath, localLinks, text])

  return (
    <article
      className="file-preview-markdown"
      onClick={(event) => handlePreviewClick(event, localLinks)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
