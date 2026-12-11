import { quoteTerminalPath, type TerminalPathQuoting } from '@terminay/protocol'

/**
 * Terminal drop handling deliberately distinguishes portable text/path drops
 * from File-object drops. A native path is inserted only when Desktop can
 * resolve one and the terminal runs on this machine's own Local server; every
 * other File drop is copied to the terminal's server, which answers with paths
 * valid there (ADR-0113).
 */
export interface TerminalDropData {
  readonly types: readonly string[]
  readonly files: ArrayLike<unknown>
  getData(format: string): string
}

export type TerminalDroppedFilePathResolver = (file: unknown) => string | undefined

/** A File as a drop hands it over: enough to name it and read it in parts. */
export interface TerminalDroppedFileSource {
  readonly name: string
  readonly size: number
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> }
}

/** Streams named files to the terminal's server and answers with their server paths. */
export type TerminalDroppedFileUploader = (
  files: readonly { readonly name: string; readonly size: number }[],
  readPart: (file: number, offset: number, length: number) => Promise<Uint8Array>,
) => Promise<readonly string[]>

function hasControlCharacters(value: string): boolean {
  return Array.from(value).some(character => {
    const codePoint = character.codePointAt(0) ?? 0
    return codePoint <= 31 || codePoint === 127
  })
}

/**
 * Quote a path for the terminal's shell (ADR-0190). `quoting` is what the
 * terminal's server reported on attach; POSIX when it reported none.
 */
export function escapeTerminalPathForShell(path: string, quoting: TerminalPathQuoting = 'posix'): string {
  return quoteTerminalPath(path, quoting)
}

function isPortableTerminalPath(value: string): boolean {
  return value.startsWith('/') || value.startsWith('~/') || value.includes('\\')
}

/**
 * What a terminal drop would insert: its shell-quoted text, or `refused` when
 * a path it names holds a C0 or DEL control character. A control byte acts on
 * the shell's line editor before quoting is read (Ctrl-C aborts the line, CR
 * submits it), so such a path is never inserted (#1015). Sources are read in
 * order: Terminay path data, host-resolved files, then a path in the text. The
 * first one present decides; a refused source does not fall back to another.
 */
export type TerminalDrop = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'refused' }

/** `path` quoted for the terminal's shell, or null when it holds a control character. */
export function terminalDropPathText(path: string, quoting: TerminalPathQuoting = 'posix'): string | null {
  return hasControlCharacters(path) ? null : escapeTerminalPathForShell(path, quoting)
}

function quotedDrop(paths: readonly string[], quoting: TerminalPathQuoting): TerminalDrop {
  const quoted: string[] = []
  for (const path of paths) {
    const text = terminalDropPathText(path, quoting)
    if (text === null) return { kind: 'refused' }
    quoted.push(text)
  }
  return { kind: 'text', text: quoted.join(' ') }
}

export function readTerminalDrop(
  dataTransfer: TerminalDropData,
  resolveDesktopFilePath?: TerminalDroppedFilePathResolver,
  quoting: TerminalPathQuoting = 'posix',
): TerminalDrop | null {
  const customPath = dataTransfer.getData('terminay/path')
  if (customPath) {
    return quotedDrop([customPath], quoting)
  }

  // Host-resolved files come before the drag's text: a file manager may also
  // offer their paths as newline-separated text, which is never one path.
  const paths =
    resolveDesktopFilePath === undefined
      ? []
      : Array.from(dataTransfer.files)
          .map(resolveDesktopFilePath)
          .filter((path): path is string => typeof path === 'string' && path.length > 0)
  if (paths.length > 0) {
    return quotedDrop(paths, quoting)
  }

  const textData = dataTransfer.getData('text/plain').trim()
  if (textData && isPortableTerminalPath(textData)) {
    return quotedDrop([textData], quoting)
  }

  return null
}

/** The shell-quoted text a terminal drop inserts; null for no path or a refused one. */
export function getTerminalDropText(
  dataTransfer: TerminalDropData,
  resolveDesktopFilePath?: TerminalDroppedFilePathResolver,
  quoting: TerminalPathQuoting = 'posix',
): string | null {
  const drop = readTerminalDrop(dataTransfer, resolveDesktopFilePath, quoting)
  return drop?.kind === 'text' ? drop.text : null
}

/** A dropped file name, or a path the server answered with, holds a control character and is never inserted. */
export class TerminalDropRefusedError extends Error {
  constructor() {
    super('A dropped path holds a control character and cannot be inserted.')
    this.name = 'TerminalDropRefusedError'
  }
}

/** A path a drag or a paste supplied, or the fact that it carried a file whose path this host cannot resolve. */
export type DroppedPath = { readonly kind: 'path'; readonly path: string } | { readonly kind: 'unavailable' }

/** `file:///Users/sam/notes%20a.md` becomes `/Users/sam/notes a.md`. Anything else is not a file URL. */
export function pathFromFileUrl(value: string): string | null {
  const trimmed = value.trim()
  if (!/^file:\/\//i.test(trimmed)) return null
  try {
    const url = new URL(trimmed)
    const path = decodeURIComponent(url.pathname)
    if (path.length === 0 || hasControlCharacters(path)) return null
    // A Windows drive arrives as `/C:/Users/…`.
    return /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path
  } catch {
    return null
  }
}

function firstUriListEntry(value: string): string {
  return value.split(/\r?\n/).find((line) => line.length > 0 && !line.startsWith('#')) ?? ''
}

/**
 * The path a drop names, unescaped: it becomes a field value, not terminal
 * input. Resolution order: Terminay's path data, then a path or file URL in
 * text, then a host-resolved native file. Nothing is read from the file.
 */
export function getDroppedPath(
  dataTransfer: TerminalDropData,
  resolveDesktopFilePath?: TerminalDroppedFilePathResolver,
): DroppedPath | null {
  const customPath = dataTransfer.getData('terminay/path')
  if (customPath && !hasControlCharacters(customPath)) return { kind: 'path', path: customPath }

  const urlPath = pathFromFileUrl(firstUriListEntry(dataTransfer.getData('text/uri-list')))
  if (urlPath !== null) return { kind: 'path', path: urlPath }

  const text = dataTransfer.getData('text/plain').trim()
  const textUrlPath = pathFromFileUrl(text)
  if (textUrlPath !== null) return { kind: 'path', path: textUrlPath }
  if (text && isPortableTerminalPath(text) && !hasControlCharacters(text)) return { kind: 'path', path: text }

  return getNativeFilePath(dataTransfer, resolveDesktopFilePath)
}

/**
 * The path a paste names when the clipboard holds a copied file or a file URL.
 * A plain path on the clipboard returns null so the field pastes it as text.
 */
export function getPastedPath(
  dataTransfer: TerminalDropData,
  resolveDesktopFilePath?: TerminalDroppedFilePathResolver,
): DroppedPath | null {
  const native = getNativeFilePath(dataTransfer, resolveDesktopFilePath)
  if (native?.kind === 'path') return native
  const urlPath =
    pathFromFileUrl(firstUriListEntry(dataTransfer.getData('text/uri-list'))) ??
    pathFromFileUrl(dataTransfer.getData('text/plain'))
  if (urlPath !== null) return { kind: 'path', path: urlPath }
  return native
}

function getNativeFilePath(
  dataTransfer: TerminalDropData,
  resolveDesktopFilePath?: TerminalDroppedFilePathResolver,
): DroppedPath | null {
  if (dataTransfer.files.length === 0) return null
  const path = resolveDesktopFilePath?.(dataTransfer.files[0])
  return typeof path === 'string' && path.length > 0 ? { kind: 'path', path } : { kind: 'unavailable' }
}

export function shouldInterceptTerminalDrop(
  dataTransfer: TerminalDropData,
  resolveDesktopFilePath?: TerminalDroppedFilePathResolver,
): boolean {
  if (dataTransfer.types.includes('terminay/path')) {
    return true
  }

  // Claim every OS file drop: a native path or an upload serves it, and one
  // that neither can serve fails visibly rather than letting the browser open
  // the file in place of the app.
  if (dataTransfer.types.includes('Files')) {
    return true
  }

  // A refused path drop is claimed too, so the browser never opens it.
  return readTerminalDrop(dataTransfer, resolveDesktopFilePath) !== null
}

/** The item list a drop event carries, as far as telling folders apart needs. */
export interface TerminalDropItems {
  readonly length: number
  readonly [index: number]: { readonly kind: string; webkitGetAsEntry?: () => { readonly isDirectory: boolean } | null } | undefined
}

/**
 * The dropped files, and whether any is a folder. Must be called during the
 * drop event itself: a browser empties `items` once the handler yields.
 */
export function droppedFileSources(
  files: ArrayLike<unknown>,
  items?: TerminalDropItems,
): { readonly files: readonly TerminalDroppedFileSource[]; readonly hasFolder: boolean } {
  let hasFolder = false
  if (items !== undefined) {
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]
      if (item?.kind === 'file' && item.webkitGetAsEntry?.()?.isDirectory === true) hasFolder = true
    }
  }
  const sources = Array.from(files).filter((value): value is TerminalDroppedFileSource => {
    const file = value as Partial<TerminalDroppedFileSource>
    return typeof file.name === 'string' && typeof file.size === 'number' && typeof file.slice === 'function'
  })
  return { files: sources, hasFolder }
}

/**
 * Copy dropped files to the terminal's server and return the shell-escaped
 * server paths, space-separated, ready to insert. Files are read part by part.
 * Throws when a file name or a returned path holds a control character.
 */
export async function uploadTerminalDropFiles(
  files: readonly TerminalDroppedFileSource[],
  upload: TerminalDroppedFileUploader,
  quoting: TerminalPathQuoting = 'posix',
): Promise<string | null> {
  if (files.length === 0) return null
  for (const file of files) {
    if (hasControlCharacters(file.name)) throw new TerminalDropRefusedError()
    if (file.name.length === 0 || !Number.isSafeInteger(file.size) || file.size < 0) {
      throw new Error('A dropped file has no usable name.')
    }
  }
  const paths = await upload(
    files.map(({ name, size }) => ({ name, size })),
    async (index, offset, length) => {
      const file = files[index]
      if (file === undefined) throw new RangeError('no such dropped file')
      return new Uint8Array(await file.slice(offset, offset + length).arrayBuffer())
    },
  )
  if (paths.length === 0) return null
  // The server names these paths; one holding a control character is never inserted.
  const drop = quotedDrop(paths, quoting)
  if (drop.kind === 'refused') throw new TerminalDropRefusedError()
  return drop.text
}
