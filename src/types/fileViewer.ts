import type { FileTextContent } from '../services/fileViewer/textEncoding'
import type {
  FileViewerCapabilities,
  FolderMarkdownTaskAggregation,
  FolderMarkdownTaskOptions,
} from '@terminay/client-core'
import type {
  FileViewerFileInfo,
  FileViewerGitDiff,
  FileViewerGitRepoInfo,
  FileViewerPreviewSource,
} from './terminay'

export type FileViewerMode = 'document' | 'preview' | 'tasks' | 'text' | 'hex' | 'diff'

export type FileViewerEngine = 'auto' | 'performant' | 'monaco'

export type FileConflictState =
  | {
      kind: 'none'
    }
  | {
      kind: 'external-change'
      diskMtimeMs: number
    }

export type FileDiffLayout = 'side-by-side' | 'unified'

export type FilePreviewKind =
  | 'markdown'
  | 'image'
  | 'pdf'
  | 'html'
  | 'text'
  | 'hex'
  | 'unsupported'

export type FileTextWindow = {
  endLine: number
  lineEndOffset: number
  lineStartOffset: number
  startLine: number
  text: string
}

export type FileReadResponse = {
  base64: string
  byteLength: number
}

export type FileSavePayload =
  | {
      kind: 'text'
      text: string
      /** The file the draft was read from began with a UTF-8 BOM; the save
       * writes it back before the text (ADR-0199). */
      byteOrderMark?: boolean
    }
  | {
      kind: 'binary'
      base64: string
    }

export type FileRangeRequest = {
  length: number
  offset: number
}

export type FileInfo = {
  exists: boolean
  extension: string
  ino: number | null
  isBinary: boolean
  isDirectory: boolean
  isFile: boolean
  isLargeFile: boolean
  isSymbolicLink: boolean
  mimeType: string | null
  mtimeMs: number | null
  name: string
  path: string
  size: number
  /** Server-authorized viewer metadata, when the shared client has supplied it. */
  viewerCapabilities?: FileViewerCapabilities
}

export type FilePreviewCapabilities = {
  canDiff: boolean
  /** The rich document editor: `.md` and `.mdx` text small enough to edit. */
  canDocument: boolean
  canEditHex: boolean
  canEditText: boolean
  canPreview: boolean
  canTasks: boolean
  canUseMonaco: boolean
  defaultMode: FileViewerMode
  fallbackMode: FileViewerMode
  previewKind: FilePreviewKind
  /** Views shown as tabs, most relevant first. */
  primaryModes: FileViewerMode[]
  /** Available views kept behind the switcher's overflow menu. */
  secondaryModes: FileViewerMode[]
  shouldPromptForEngineChoice: boolean
}

export type FileSessionState = {
  conflict: FileConflictState
  diffLayout: FileDiffLayout
  draftMtimeMs: number | null
  engine: FileViewerEngine
  file: FileInfo
  isDirty: boolean
  mode: FileViewerMode
}

export type GitFileDiff = {
  hunks: GitFileDiffHunk[]
  isBinary: boolean
  isTracked: boolean
  path: string
  repositoryRoot: string | null
  tooLarge: boolean
}

export type GitFileDiffHunk = {
  header: string
  lines: GitFileDiffLine[]
}

export type GitFileDiffLine = {
  newLineNumber: number | null
  oldLineNumber: number | null
  type: 'add' | 'context' | 'delete'
  value: string
}

export type FileWatchEvent = {
  exists: boolean
  mtimeMs: number | null
  path: string
  size: number
  type: 'deleted' | 'error' | 'renamed' | 'updated'
}

/** The disk state a full save's draft is based on, as the panel read it. */
export type FileSaveBase = {
  mtimeMs: number
  size: number
}

/** The server refused a save because the file changed on disk. */
export class FileSaveConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FileSaveConflictError'
  }
}

export type FileViewerGateway = {
  aggregateFolderMarkdownTasks: (
    path: string,
    projectRootPath: string,
    options?: FolderMarkdownTaskOptions,
  ) => Promise<FolderMarkdownTaskAggregation>
  getFileDiff: (path: string) => Promise<GitFileDiff>
  getFileInfo: (path: string) => Promise<FileInfo>
  getGitRepoInfo: (path: string) => Promise<FileViewerGitRepoInfo>
  getMutationRevision: (path: string) => Promise<Pick<FileInfo, 'ino' | 'mtimeMs' | 'size'>>
  getPreviewSource: (path: string) => Promise<FileViewerPreviewSource>
  onFileWatchEvent: (listener: (event: FileWatchEvent) => void) => () => void
  readFileBytes: (path: string, range: FileRangeRequest) => Promise<FileReadResponse>
  /** Strict UTF-8: rejects with a FileTextDecodeError when the file is not
   * valid UTF-8, and reports a leading BOM instead of returning it as text. */
  readFileText: (path: string) => Promise<FileTextContent>
  readFileTextWindow: (path: string, range: FileRangeRequest) => Promise<FileTextWindow>
  /** `base` is the disk state the draft is based on; a file that no longer
   * has it is refused with a FileSaveConflictError. */
  saveFile: (path: string, payload: FileSavePayload, base?: FileSaveBase) => Promise<FileInfo>
  unwatchFile: (path: string) => Promise<void>
  watchFile: (path: string) => Promise<void>
}

export type FilePanelParams = {
  filePath: string
  initialMode?: FileViewerMode
}

export function toFileInfo(fileInfo: FileViewerFileInfo): FileInfo {
  return {
    exists: fileInfo.exists,
    extension: fileInfo.extension,
    ino: fileInfo.ino,
    isBinary: false,
    isDirectory: fileInfo.isDirectory,
    isFile: fileInfo.isFile,
    isLargeFile: fileInfo.size > 100 * 1024 * 1024,
    isSymbolicLink: fileInfo.isSymbolicLink,
    mimeType: null,
    mtimeMs: fileInfo.mtimeMs,
    name: fileInfo.name,
    path: fileInfo.path,
    size: fileInfo.size,
  }
}

export function toGitFileDiff(gitDiff: FileViewerGitDiff): GitFileDiff {
  return {
    hunks: gitDiff.hunks,
    isBinary: gitDiff.isBinary,
    isTracked: gitDiff.isTracked,
    path: gitDiff.path,
    repositoryRoot: gitDiff.repoRoot,
    tooLarge: gitDiff.tooLarge,
  }
}
