import type { FileInfo } from '../../types/fileViewer'

/**
 * Whole-file text in the file viewer is strict UTF-8 (ADR-0199). A leading
 * byte order mark is not part of the editor text: it travels beside the text
 * and is written back by every save of that text.
 */
export type FileTextContent = {
  text: string
  byteOrderMark: boolean
}

const BYTE_ORDER_MARK = '\uFEFF'

/** The file's bytes are not valid UTF-8, so it cannot be edited as text. */
export class FileTextDecodeError extends Error {
  constructor(message = 'The file is not valid UTF-8 text.') {
    super(message)
    this.name = 'FileTextDecodeError'
  }
}

export function isFileTextDecodeError(error: unknown): error is FileTextDecodeError {
  return error instanceof Error && error.name === 'FileTextDecodeError'
}

/** Decode a whole file strictly. One leading BOM is removed and reported;
 * any malformed sequence throws rather than becoming U+FFFD. */
export function decodeFileText(bytes: Uint8Array): FileTextContent {
  let decoded: string
  try {
    decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new FileTextDecodeError()
  }
  return splitByteOrderMark(decoded)
}

/** Separate one leading U+FEFF, decoded from a file's first bytes, from the
 * text the editor shows. */
export function splitByteOrderMark(decoded: string): FileTextContent {
  const byteOrderMark = decoded.startsWith(BYTE_ORDER_MARK)
  return { text: byteOrderMark ? decoded.slice(1) : decoded, byteOrderMark }
}

/** The text to send for a save: the BOM, when the draft's file had one, is
 * always prepended, even if the text itself begins with U+FEFF. */
export function withByteOrderMark(text: string, byteOrderMark: boolean | undefined): string {
  return byteOrderMark === true ? BYTE_ORDER_MARK + text : text
}

/** Whether two contents encode to the same bytes. A text that itself starts
 * with U+FEFF and no BOM writes the same bytes as the rest of it with one. */
export function sameFileTextContent(left: FileTextContent, right: FileTextContent): boolean {
  return withByteOrderMark(left.text, left.byteOrderMark) === withByteOrderMark(right.text, right.byteOrderMark)
}

/** The disk state a panel found not to be valid UTF-8. */
export type UndecodableTextRecord = Pick<FileInfo, 'mtimeMs' | 'path' | 'size'>

export function undecodableTextRecord(info: FileInfo): UndecodableTextRecord {
  return { mtimeMs: info.mtimeMs, path: info.path, size: info.size }
}

/** The file as the panel presents it: still undecodable while its path, size
 * and mtime match the record, so a refresh cannot turn it back into text. */
export function matchesUndecodableText(info: FileInfo, record: UndecodableTextRecord | null): boolean {
  // Without a known mtime a same-size rewrite is invisible, so the record
  // never outlives the read that made it.
  return (
    record !== null &&
    record.mtimeMs !== null &&
    record.path === info.path &&
    record.size === info.size &&
    record.mtimeMs === info.mtimeMs
  )
}

/** The file as the panel presents it: still undecodable while its path, size
 * and mtime match the record, so a refresh cannot turn it back into text. */
export function presentFileInfo(info: FileInfo, record: UndecodableTextRecord | null): FileInfo {
  return matchesUndecodableText(info, record) ? asUndecodableTextInfo(info) : info
}

/** A file the server classified as text that is not valid UTF-8 is shown
 * like binary data: in HEX, with no text, preview or diff views. */
export function asUndecodableTextInfo(info: FileInfo): FileInfo {
  if (info.isBinary && info.viewerCapabilities?.isBinary === true) return info
  const capabilities = info.viewerCapabilities
  return {
    ...info,
    isBinary: true,
    viewerCapabilities: {
      relativePath: capabilities?.relativePath ?? info.name,
      size: info.size,
      ...(info.mtimeMs === null ? {} : { mtimeMs: info.mtimeMs }),
      ...(info.mimeType === null ? {} : { mimeType: info.mimeType }),
      isLargeFile: info.isLargeFile,
      inspectedBytes: capabilities?.inspectedBytes ?? 0,
      inspectionTruncated: capabilities?.inspectionTruncated ?? true,
      ...capabilities,
      canDiff: false,
      canEditHex: capabilities?.canEditHex ?? true,
      canEditText: false,
      isBinary: true,
      preferredMode: 'hex',
      previewKind: 'hex',
      safePreview: false,
    },
  }
}
