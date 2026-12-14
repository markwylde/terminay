import type { MouseEvent } from 'react'
import { openExternalUrl } from '../../host/nativeActions'

/**
 * The URL the workspace will hand to the system browser for a link in content it
 * rendered for a user: a credential-free `http:`/`https:` URL, checked the way
 * the HTML and MDX preview links are (ADR-0197). Anything else — another
 * scheme, a URL carrying a username or password, or something the URL parser
 * rejects — is not opened.
 */
function credentialFreeExternalUrl(href: string): string | undefined {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return undefined
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
  if (url.username !== '' || url.password !== '') return undefined
  return url.href
}

export type ContentLinkOptions = {
  /** Whether a resolved local `file://` link opens in the app. A grant tab
   * turns it off and opens nothing (ADR-0160); a surface with no local files,
   * like a task label, leaves it on and never produces such a link. */
  localLinks?: boolean
  /** Whether a fragment link is left for the document to handle, as a preview
   * does so it can scroll to its own anchor. A surface with no anchors, like a
   * task label, passes false so a fragment link cannot change the workspace's
   * location. */
  allowFragments?: boolean
}

/**
 * Intercepts a link inside content the workspace renders for a user (a Markdown
 * preview, a task label). The content is untrusted, so it never navigates the
 * workspace: a credential-free external link opens through the external-link
 * policy, a resolved local file opens in the app when local links are on, and
 * every other link does nothing. A primary or middle click only, so a
 * right-click is left to the context menu (issue #778, issue #1035).
 */
export function handleContentLinkClick(
  event: MouseEvent<HTMLElement>,
  { localLinks = true, allowFragments = true }: ContentLinkOptions = {},
): void {
  if (event.button !== 0 && event.button !== 1) {
    return
  }

  if (!(event.target instanceof Element)) {
    return
  }

  const anchor = event.target.closest('a')
  const href = anchor?.getAttribute('href')

  if (href === null || href === undefined) {
    return
  }

  // A fragment link is left to the document unless this surface says not to. An
  // empty `href` resolves to the current document URL, which would reload the
  // workspace and drop its route, so it is always prevented.
  if (href.startsWith('#')) {
    if (!allowFragments) event.preventDefault()
    return
  }
  if (href === '') {
    event.preventDefault()
    return
  }

  // A content surface must never navigate the workspace: intercept every other
  // link and hand it to the app, or ignore it.
  event.preventDefault()

  const external = credentialFreeExternalUrl(href)
  if (external !== undefined) {
    void openExternalUrl(external)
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
