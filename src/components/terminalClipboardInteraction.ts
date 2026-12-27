/**
 * Terminal selection copies are deliberately UI-only. A clipboard denial must
 * not affect the terminal attachment or make the next copy impossible.
 */
export async function copyTerminalSelection(
  selectedText: string,
  writeClipboardText: (text: string) => Promise<void> | void,
): Promise<boolean> {
  if (selectedText.length === 0) {
    return false
  }

  try {
    await writeClipboardText(selectedText)
    return true
  } catch {
    // Clipboard permissions and platform clipboard services are independent of
    // the terminal transport. Treat a failure as recoverable so the user can
    // immediately select/copy again after correcting it.
    return false
  }
}

/**
 * Whether a `copy` event in the page is one the active terminal's selection
 * belongs on the clipboard for, rather than a copy of something else.
 */
export function isTerminalCopySource(
  target: EventTarget | null,
  selection: Pick<Selection, 'isCollapsed' | 'anchorNode' | 'focusNode'> | null,
  sessionId: string,
): boolean {
  if (isInTerminal(target as Node | null, sessionId)) return true

  // Any other xterm view is a copy of its own, though its selection never
  // shows in the document's.
  const element = elementOf(target as Node | null)
  if (element?.closest('input, textarea, select, .xterm') || (element as HTMLElement | null)?.isContentEditable) {
    return false
  }

  if (!selection || selection.isCollapsed) return true
  return isInTerminal(selection.anchorNode, sessionId) && isInTerminal(selection.focusNode, sessionId)
}

/** A copy event or a selection can start at a text node, or at the document. */
function elementOf(node: Node | null): Element | null {
  if (!node) return null
  return 'closest' in node ? (node as Element) : node.parentElement
}

function isInTerminal(node: Node | null, sessionId: string): boolean {
  const panel = elementOf(node)?.closest('.xterm')?.closest('[data-terminay-terminal-session-id]')
  return panel?.getAttribute('data-terminay-terminal-session-id') === sessionId
}
