import type { FileReadResponse, FileSavePayload } from '../../types/fileViewer'
import { decodeFileText, type FileTextContent, splitByteOrderMark, withByteOrderMark } from './textEncoding'

function decodeBase64(base64: string): Uint8Array {
  const binary = window.atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const value of bytes) {
    binary += String.fromCharCode(value)
  }
  return window.btoa(binary)
}

export type FileDraftBuffer = ReturnType<typeof createFileDraftBuffer>

export function createFileDraftBuffer(options: {
  base64?: string
  text?: string
}) {
  // The comparison base includes the BOM. The editor text stores it separately.
  let initialText: string | null = options.text ?? null
  let draftText: string | null = options.text ?? null
  let draftByteOrderMark = false
  let initialBytes = options.base64 ? decodeBase64(options.base64) : null
  let draftBytes = initialBytes ? initialBytes.slice() : null
  // Counts every change to the draft, so a caller can tell whether the draft
  // changed across an await without comparing its content.
  let revision = 0

  const getTextContent = (): FileTextContent => draftBytes
    ? splitByteOrderMark(new TextDecoder('utf-8', { ignoreBOM: true }).decode(draftBytes))
    : { text: draftText ?? '', byteOrderMark: draftByteOrderMark }

  const encodeDraftText = () => new TextEncoder().encode(withByteOrderMark(draftText ?? '', draftByteOrderMark))
  const decodeTextBase = () => {
    if (!initialBytes) return
    try {
      const base = decodeFileText(initialBytes)
      initialText = withByteOrderMark(base.text, base.byteOrderMark)
      initialBytes = null
    } catch {
      // Invalid UTF-8 has no equivalent text base. Keep the original bytes.
    }
  }

  return {
    getBase64(): string {
      return encodeBase64(draftBytes ?? encodeDraftText())
    },
    getByteLength(): number {
      return (draftBytes ?? encodeDraftText()).byteLength
    },
    getPayload(): FileSavePayload {
      if (draftBytes) {
        return {
          kind: 'binary',
          base64: encodeBase64(draftBytes),
        }
      }

      return {
        kind: 'text',
        text: draftText ?? '',
        ...(draftByteOrderMark ? { byteOrderMark: true } : {}),
      }
    },
    getRevision(): number {
      return revision
    },
    getTextContent,
    getText(): string {
      return getTextContent().text
    },
    isDirty(): boolean {
      if (draftBytes && initialBytes) {
        if (draftBytes.length !== initialBytes.length) {
          return true
        }

        for (let index = 0; index < draftBytes.length; index += 1) {
          if (draftBytes[index] !== initialBytes[index]) {
            return true
          }
        }

        return false
      }

      return initialBytes !== null || withByteOrderMark(draftText ?? '', draftByteOrderMark) !== (initialText ?? '')
    },
    /**
     * Make `payload` the content on disk without touching the draft. The
     * draft may have moved on while the save was in flight; it then stays
     * dirty against what was saved.
     */
    markSaved(payload: FileSavePayload) {
      if (payload.kind === 'binary') {
        initialBytes = decodeBase64(payload.base64)
        initialText = null
        if (!draftBytes) decodeTextBase()
      } else {
        initialText = withByteOrderMark(payload.text, payload.byteOrderMark)
        initialBytes = draftBytes ? new TextEncoder().encode(initialText) : null
      }
    },
    replaceBytes(base64: string) {
      const next = decodeBase64(base64)
      revision += 1
      initialBytes = next.slice()
      draftBytes = next.slice()
      draftText = null
      initialText = null
    },
    replaceFromRead(readResponse: FileReadResponse) {
      this.replaceBytes(readResponse.base64)
    },
    replaceText(text: string, byteOrderMark = false) {
      revision += 1
      initialText = withByteOrderMark(text, byteOrderMark)
      draftText = text
      draftByteOrderMark = byteOrderMark
      initialBytes = null
      draftBytes = null
    },
    setByte(offset: number, value: number) {
      revision += 1
      if (!draftBytes) {
        draftBytes = encodeDraftText()
        initialBytes ??= new TextEncoder().encode(initialText ?? '')
        draftText = null
      }

      if (offset >= 0 && offset < draftBytes.length) {
        draftBytes[offset] = value
      }
    },
    setText(text: string) {
      // Writing back the text it already holds is not a change.
      const current = getTextContent()
      if (text !== current.text) revision += 1
      if (draftBytes) decodeTextBase()
      draftText = text
      draftByteOrderMark = current.byteOrderMark
      draftBytes = null
    },
  }
}
