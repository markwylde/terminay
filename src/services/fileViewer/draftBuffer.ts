import type { FileReadResponse, FileSavePayload } from '../../types/fileViewer'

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
  let initialText: string | null = options.text ?? null
  let draftText: string | null = options.text ?? null
  let initialBytes = options.base64 ? decodeBase64(options.base64) : null
  let draftBytes = initialBytes ? initialBytes.slice() : null
  // Counts every change to the draft, so a caller can tell whether the draft
  // changed across an await without comparing its content.
  let revision = 0

  return {
    getBase64(): string {
      if (draftBytes) {
        return encodeBase64(draftBytes)
      }

      if (draftText !== null) {
        return window.btoa(unescape(encodeURIComponent(draftText)))
      }

      return ''
    },
    getByteLength(): number {
      if (draftBytes) {
        return draftBytes.length
      }

      return new TextEncoder().encode(draftText ?? '').length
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
      }
    },
    getRevision(): number {
      return revision
    },
    getText(): string {
      if (draftText !== null) {
        return draftText
      }

      if (draftBytes) {
        return new TextDecoder().decode(draftBytes)
      }

      return ''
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

      return (draftText ?? '') !== (initialText ?? '')
    },
    /**
     * Make `payload` the content on disk without touching the draft. The
     * draft may have moved on while the save was in flight; it then stays
     * dirty against what was saved.
     */
    markSaved(payload: FileSavePayload) {
      if (draftBytes) {
        initialBytes =
          payload.kind === 'binary'
            ? decodeBase64(payload.base64)
            : new TextEncoder().encode(payload.text)
        initialText = null
        return
      }
      initialText =
        payload.kind === 'text'
          ? payload.text
          : new TextDecoder().decode(decodeBase64(payload.base64))
      initialBytes = null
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
    replaceText(text: string) {
      revision += 1
      initialText = text
      draftText = text
      initialBytes = null
      draftBytes = null
    },
    setByte(offset: number, value: number) {
      revision += 1
      if (!draftBytes) {
        const encoder = new TextEncoder()
        draftBytes = encoder.encode(draftText ?? '')
        initialBytes = encoder.encode(initialText ?? '')
        draftText = null
        initialText = null
      }

      if (offset >= 0 && offset < draftBytes.length) {
        draftBytes[offset] = value
      }
    },
    setText(text: string) {
      // Writing back the text it already holds is not a change.
      if (draftBytes !== null || draftText !== text) revision += 1
      if (initialText === null && initialBytes) {
        initialText = new TextDecoder().decode(initialBytes)
      }
      draftText = text
      draftBytes = null
      initialBytes = null
    },
  }
}
