import { FileViewerClient, type FileObservationClient } from '@terminay/client-core'
import type { JsonValue } from '@terminay/protocol'
import type {
  FileInfo,
  FileRangeRequest,
  FileReadResponse,
  FileSaveBase,
  FileSavePayload,
  FileTextWindow,
  FileViewerGateway,
} from '../../types/fileViewer'
import { FileSaveConflictError, toGitFileDiff } from '../../types/fileViewer'
import { isFileSessionGone } from './fileSessionGone'
import { decodeFileText, type FileTextContent, withByteOrderMark } from './textEncoding'

const MAX_READ_BYTES = 128 * 1024 * 1024
const RANGE_BYTES = 1024 * 1024
const FOLDER_TASK_QUERY_DEADLINE_MS = 8000
const TEXT_READ_ATTEMPTS = 3

/**
 * Selected-server projection for FilePanel. Presentation paths are converted
 * to canonical project-relative protocol paths before every operation.
 */
export function createServerFileGateway(options: Readonly<{
  client: FileViewerClient
  observationClient?: FileObservationClient
  projectId: string
  projectRoot: string
  /** A terminal-path read grant (ADR-0160): the gateway reads that one file
   * and refuses everything else. `projectRoot` is then the file's directory. */
  grantId?: string
}>): FileViewerGateway {
  if (options.grantId !== undefined) return createGrantFileGateway({ ...options, grantId: options.grantId })
  const relative = (path: string) => toProjectRelativePath(options.projectRoot, path)
  const watchListeners = new Set<Parameters<FileViewerGateway['onFileWatchEvent']>[0]>()
  const watches = new Map<string, { subscriptionId: string; unsubscribe: () => void }>()
  const readBytes = async (path: string, range: FileRangeRequest): Promise<FileReadResponse> => {
    if (!Number.isSafeInteger(range.offset) || range.offset < 0 || !Number.isSafeInteger(range.length) || range.length < 0 || range.length > MAX_READ_BYTES) {
      throw new RangeError('file read range is invalid')
    }
    const chunks: Uint8Array[] = []
    let offset = range.offset
    let remaining = range.length
    while (remaining > 0) {
      const length = Math.min(remaining, RANGE_BYTES)
      const result = await options.client.readContentRange(relative(path), offset, length, options.projectId)
      chunks.push(result.bytes)
      offset += result.bytes.byteLength
      remaining -= result.bytes.byteLength
      if (result.bytes.byteLength < length || result.truncated) break
    }
    const bytes = joinBytes(chunks)
    return { base64: bytesToBase64(bytes), byteLength: bytes.byteLength }
  }

  return {
    async aggregateFolderMarkdownTasks(path, _projectRootPath, taskOptions = {}) {
      return options.client.getFolderMarkdownTasks(relative(path), options.projectId, taskOptions, { deadlineMs: FOLDER_TASK_QUERY_DEADLINE_MS })
    },
    async getFileDiff(path) {
      return toGitFileDiff(await options.client.getGitDiff(relative(path), options.projectId) as never)
    },
    async getFileInfo(path: string): Promise<FileInfo> {
      const capabilities = await options.client.getCapabilities(relative(path), options.projectId)
      return {
        exists: true,
        extension: extensionOf(path),
        ino: null,
        isBinary: capabilities.isBinary,
        isDirectory: false,
        isFile: true,
        isLargeFile: capabilities.isLargeFile,
        isSymbolicLink: false,
        mimeType: capabilities.mimeType ?? null,
        mtimeMs: capabilities.mtimeMs ?? null,
        name: nameOf(path),
        path,
        size: capabilities.size,
        viewerCapabilities: capabilities,
      }
    },
    async getGitRepoInfo(path) {
      const value = await options.client.getGitDiff(relative(path), options.projectId) as Record<string, unknown>
      return {
        canDiff: value.gitAvailable === true && value.isTracked === true,
        gitAvailable: value.gitAvailable === true,
        isTracked: value.isTracked === true,
        path,
        relativePath: typeof value.relativePath === 'string' ? value.relativePath : relative(path),
        repoRoot: typeof value.repoRoot === 'string' ? value.repoRoot : null,
      }
    },
    async getMutationRevision(path) {
      const revision = await options.client.getMutationRevision(relative(path), options.projectId)
      return { ino: revision.ino, mtimeMs: revision.mtimeMs, size: revision.size }
    },
    getPreviewSource: unsupportedPreviewSource,
    onFileWatchEvent(listener) {
      watchListeners.add(listener)
      return () => watchListeners.delete(listener)
    },
    readFileBytes: readBytes,
    async readFileText(path: string): Promise<FileTextContent> {
      // Ranged reads are not one snapshot: a file being written can be cut
      // inside a character. Only bytes read from a file that kept its size and
      // mtime throughout may be declared undecodable.
      for (let attempt = 1; ; attempt += 1) {
        const before = await options.client.getCapabilities(relative(path), options.projectId)
        if (before.size > MAX_READ_BYTES) throw new RangeError('file is too large for an in-memory text read')
        const bytes = await readBytes(path, { offset: 0, length: before.size })
        try {
          return decodeFileText(base64ToBytes(bytes.base64))
        } catch (error) {
          if (attempt >= TEXT_READ_ATTEMPTS) throw error
          const after = await options.client.getCapabilities(relative(path), options.projectId)
          const steady = bytes.byteLength === before.size && after.size === before.size && after.mtimeMs === before.mtimeMs
          if (steady) throw error
        }
      }
    },
    async readFileTextWindow(path: string, range: FileRangeRequest): Promise<FileTextWindow> {
      const bytes = await readBytes(path, range)
      const text = new TextDecoder().decode(base64ToBytes(bytes.base64))
      const lineCount = text.length === 0 ? 0 : text.split(/\r?\n/).length
      return { endLine: lineCount, lineEndOffset: range.offset + bytes.byteLength, lineStartOffset: range.offset, startLine: 0, text }
    },
    async saveFile(path: string, payload: FileSavePayload, base?: FileSaveBase): Promise<FileInfo> {
      const draft = payload.kind === 'text'
        ? withByteOrderMark(payload.text, payload.byteOrderMark)
        : base64ToBytes(payload.base64)
      const openCleanSession = async () => {
        const opened = await options.client.openFile(relative(path), options.projectId)
        if (opened.metadata.dirty) {
          throw new Error('Another window has unsaved changes to this file. Save or discard them there, then try again.')
        }
        return opened
      }
      let session = await openCleanSession()
      let edited: Awaited<ReturnType<typeof options.client.editSession>>
      try {
        edited = await options.client.editSession(session.sessionId, draft, session.metadata.draftRevision)
      } catch (error) {
        // A clean session can be evicted between its open and this edit
        // (ADR-0205): open the file once more.
        if (!isFileSessionGone(error)) throw error
        session = await openCleanSession()
        edited = await options.client.editSession(session.sessionId, draft, session.metadata.draftRevision)
      }
      const expectedDraftRevision = editedDraftRevision(edited)
      // The panel retains its draft. Drop only our server draft on failure,
      // so it can be evicted and a peer's newer draft stays intact (ADR-0205).
      const dropDraft = () => options.client.reloadSession(session.sessionId, { expectedDraftRevision }).catch(() => undefined)
      let saved: Awaited<ReturnType<typeof options.client.saveSession>>
      try {
        saved = await options.client.saveSession(session.sessionId, undefined, expectedDraftRevision, base)
      } catch (error) {
        await dropDraft()
        throw error
      }
      if (isRefused(saved)) await dropDraft()
      throwIfRefused(saved)
      return this.getFileInfo(path)
    },
    async unwatchFile(path) {
      const watch = watches.get(path)
      if (watch === undefined) return
      watches.delete(path)
      watch.unsubscribe()
      await options.observationClient?.stopWatch(watch.subscriptionId)
    },
    async watchFile(path) {
      if (watches.has(path)) return
      if (options.observationClient === undefined) {
        throw new Error('Server file observation is unavailable.')
      }
      const handle = await options.observationClient.startWatch(options.projectId, relative(path))
      const unsubscribe = await options.observationClient.subscribeWatch(handle, (event) => {
        void (async () => {
          const deleted = event.kind === 'deleted' || event.kind === 'unavailable'
          const info = deleted ? undefined : await options.client.getCapabilities(event.resource, options.projectId).catch(() => undefined)
          for (const listener of watchListeners) {
            listener({
              exists: !deleted && info !== undefined,
              mtimeMs: info?.mtimeMs ?? null,
              path,
              size: info?.size ?? 0,
              type: event.kind === 'deleted' ? 'deleted' : event.kind === 'renamed' ? 'renamed' : 'updated',
            })
          }
        })()
      }, () => {
        for (const listener of watchListeners) {
          listener({ exists: true, mtimeMs: null, path, size: 0, type: 'updated' })
        }
      })
      watches.set(path, { subscriptionId: handle.subscriptionId, unsubscribe })
    },
  }
}

const READ_ONLY_MESSAGE = 'This file is open read-only.'

/** The read-only gateway of a grant tab. Reads go through the grant-scoped
 * client with the file's basename; writes, diffs, tasks and watches throw so
 * nothing can fall back to the project root. */
function createGrantFileGateway(options: Readonly<{
  client: FileViewerClient
  projectId: string
  projectRoot: string
  grantId: string
}>): FileViewerGateway {
  const base = createServerFileGateway({
    client: options.client.forGrant(options.grantId),
    projectId: options.projectId,
    projectRoot: options.projectRoot,
  })
  const refuse = () => Promise.reject(new Error(READ_ONLY_MESSAGE))
  return {
    ...base,
    aggregateFolderMarkdownTasks: refuse,
    getFileDiff: refuse,
    async getGitRepoInfo(path) {
      return { canDiff: false, gitAvailable: false, isTracked: false, path, relativePath: nameOf(path), repoRoot: null }
    },
    getMutationRevision: refuse,
    saveFile: refuse,
    async unwatchFile() {},
    watchFile: refuse,
  }
}

function unsupportedPreviewSource(): Promise<never> {
  return Promise.reject(new Error('File preview source is unavailable.'))
}

export function toProjectRelativePath(projectRoot: string, candidatePath: string): string {
  const root = comparableMacPath(normalizePath(projectRoot))
  const candidate = comparableMacPath(normalizePath(candidatePath))
  if (!root || root === '.') return validateRelative(candidate)
  if (candidate === root) return '.'
  const prefix = root.endsWith('/') ? root : `${root}/`
  if (candidate.startsWith(prefix)) return validateRelative(candidate.slice(prefix.length))
  if (!candidate.startsWith('/')) return validateRelative(candidate)
  throw new TypeError('file path is outside the project root')
}

function comparableMacPath(path: string): string {
  return path.startsWith('/private/var/') ? path.slice('/private'.length) : path
}

function validateRelative(path: string): string {
  if (!path || path === '.') return '.'
  if (path.startsWith('/') || path.split('/').some((part) => part === '..' || part.length === 0)) throw new TypeError('file path is outside the project root')
  return path
}

function normalizePath(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  if (normalized === '/') return normalized
  return normalized.endsWith('/') ? normalized.slice(0, -1) : normalized
}

function nameOf(path: string): string { return normalizePath(path).split('/').at(-1) || path }
function extensionOf(path: string): string {
  const name = nameOf(path)
  const index = name.lastIndexOf('.')
  return index > 0 ? name.slice(index) : ''
}
function joinBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const length = chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
  const joined = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.byteLength }
  return joined
}
function bytesToBase64(bytes: Uint8Array): string { let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary) }
function base64ToBytes(value: string): Uint8Array { return Uint8Array.from(atob(value), (character) => character.charCodeAt(0)) }

/** A file mutation the server refused is a failed save, never a silent one. A
 * refusal because the file changed on disk is a conflict the panel shows. */
function isRefused(result: unknown): boolean {
  return typeof result === 'object' && result !== null && (result as { ok?: unknown }).ok === false
}

function editedDraftRevision(result: JsonValue): number {
  throwIfRefused(result)
  const state = result && typeof result === 'object' && !Array.isArray(result) && result.ok === true ? result.value : null
  if (state && typeof state === 'object' && !Array.isArray(state) && typeof state.draftRevision === 'number' && Number.isSafeInteger(state.draftRevision) && state.draftRevision >= 0) {
    return state.draftRevision
  }
  throw new Error('The file session returned an invalid draft revision.')
}

function throwIfRefused(result: unknown): void {
  if (!isRefused(result)) return
  const error = (result as { error?: { code?: unknown; message?: unknown; details?: { reason?: unknown } } }).error
  const message = typeof error?.message === 'string' ? error.message : 'The server refused the save.'
  const reason = error?.details?.reason
  if (error?.code === 'revision_conflict' || reason === 'draft_revision') {
    throw new Error('The file draft changed in another window. Your edits are still here. Try saving again.')
  }
  if (error?.code === 'save_precondition' && reason !== 'disk_unchecked') throw new FileSaveConflictError(message)
  throw new Error(message)
}
