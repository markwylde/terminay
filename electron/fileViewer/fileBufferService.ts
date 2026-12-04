import { randomUUID } from 'node:crypto'
import type { Stats } from 'node:fs'
import { lstat, open, realpath, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import type { FileViewerSaveResult, FileViewerSparseFileSaveRequest } from '../../src/types/terminay'
import { normalizeFileViewerPath } from './pathUtils'

const COPY_CHUNK_BYTES = 64 * 1024
const MAX_SPARSE_FILE_EDITS = 10_000
const MAX_SPARSE_FILE_EDIT_BYTES = 1024 * 1024
const MAX_SPARSE_FILE_INSERTED_BYTES = 8 * 1024 * 1024

type ScopedFile = {
  canonicalPath: string
  canonicalProjectRoot: string
  stats: Stats
}

/**
 * The embedded server's bounded sparse save (`file.saveSparse`): applies
 * sorted byte-range edits to a project file through a temporary file and an
 * atomic rename of its canonical path.
 */
export class FileBufferService {
  constructor(private readonly getHomePath: () => string) {}

  normalizePath(rawPath: string): string {
    return normalizeFileViewerPath(rawPath, this.getHomePath())
  }

  async saveSparseFile(payload: FileViewerSparseFileSaveRequest): Promise<FileViewerSaveResult> {
    const scoped = await this.resolveScopedFile(payload.path, payload.projectRoot)
    if (
      scoped.stats.ino !== payload.expectedIno ||
      scoped.stats.size !== payload.expectedSize ||
      scoped.stats.mtimeMs !== payload.expectedMtimeMs
    ) {
      throw new Error('File changed on disk before the sparse draft could be saved.')
    }
    if (!Array.isArray(payload.edits) || payload.edits.length < 1 || payload.edits.length > MAX_SPARSE_FILE_EDITS) {
      throw new Error(`Sparse saves require between 1 and ${MAX_SPARSE_FILE_EDITS} edits.`)
    }

    let previousEnd = 0
    let insertedBytes = 0
    const edits = payload.edits.map((edit, index) => {
      if (
        !Number.isSafeInteger(edit.start) ||
        !Number.isSafeInteger(edit.end) ||
        edit.start < previousEnd ||
        edit.end < edit.start ||
        edit.end > scoped.stats.size
      ) {
        throw new Error('Sparse file edits must be sorted, non-overlapping byte ranges within the file.')
      }
      if (index > 0 && edit.start < payload.edits[index - 1].end) {
        throw new Error('Sparse file edits must not overlap.')
      }
      const replacement = Buffer.from(edit.dataBase64, 'base64')
      if (replacement.length > MAX_SPARSE_FILE_EDIT_BYTES) {
        throw new Error(`A sparse file edit exceeds the ${MAX_SPARSE_FILE_EDIT_BYTES} byte limit.`)
      }
      if (replacement.toString('base64').replace(/=+$/, '') !== edit.dataBase64.replace(/=+$/, '')) {
        throw new Error('Sparse file edit data is not valid base64.')
      }
      insertedBytes += replacement.length
      if (insertedBytes > MAX_SPARSE_FILE_INSERTED_BYTES) {
        throw new Error(`Sparse file edits exceed the ${MAX_SPARSE_FILE_INSERTED_BYTES} byte total limit.`)
      }
      previousEnd = edit.end
      return { ...edit, replacement }
    })

    const tempPath = path.join(
      path.dirname(scoped.canonicalPath),
      `.${path.basename(scoped.canonicalPath)}.${randomUUID()}.tmp`,
    )
    const source = await open(scoped.canonicalPath, 'r')
    let destination: Awaited<ReturnType<typeof open>> | null = null

    try {
      destination = await open(tempPath, 'wx', scoped.stats.mode)
      let sourceOffset = 0
      let destinationOffset = 0

      const writeAll = async (buffer: Buffer) => {
        let written = 0
        while (written < buffer.length) {
          const result = await destination?.write(
            buffer,
            written,
            buffer.length - written,
            destinationOffset + written,
          )
          if (!result || result.bytesWritten === 0) {
            throw new Error('Unable to write the sparse file temporary file.')
          }
          written += result.bytesWritten
        }
        destinationOffset += written
      }

      const copyRange = async (end: number) => {
        const buffer = Buffer.allocUnsafe(COPY_CHUNK_BYTES)
        while (sourceOffset < end) {
          const length = Math.min(buffer.length, end - sourceOffset)
          const { bytesRead } = await source.read(buffer, 0, length, sourceOffset)
          if (bytesRead === 0) {
            throw new Error('File ended while applying sparse file edits.')
          }
          await writeAll(buffer.subarray(0, bytesRead))
          sourceOffset += bytesRead
        }
      }

      for (const edit of edits) {
        await copyRange(edit.start)
        sourceOffset = edit.end
        if (edit.replacement.length > 0) {
          await writeAll(edit.replacement)
        }
      }
      await copyRange(scoped.stats.size)
      await destination.sync()
      await destination.close()
      destination = null

      const beforeReplace = await this.resolveScopedFile(payload.path, payload.projectRoot)
      if (
        beforeReplace.stats.dev !== scoped.stats.dev ||
        beforeReplace.stats.ino !== scoped.stats.ino ||
        beforeReplace.stats.size !== scoped.stats.size ||
        beforeReplace.stats.mtimeMs !== scoped.stats.mtimeMs
      ) {
        throw new Error('File changed on disk while the sparse draft was being saved.')
      }

      await rename(tempPath, scoped.canonicalPath)
      const directory = await open(path.dirname(scoped.canonicalPath), 'r')
      try {
        await directory.sync()
      } finally {
        await directory.close()
      }
    } catch (error) {
      await destination?.close().catch(() => undefined)
      await rm(tempPath, { force: true }).catch(() => undefined)
      throw error
    } finally {
      await source.close()
    }

    const savedStats = await stat(scoped.canonicalPath)
    return {
      byteLength: savedStats.size,
      path: scoped.canonicalPath,
      savedAt: new Date().toISOString(),
      size: savedStats.size,
    }
  }

  private async resolveScopedFile(rawPath: string, rawProjectRoot: string): Promise<ScopedFile> {
    const resolvedPath = this.normalizePath(rawPath)
    const resolvedProjectRoot = this.normalizePath(rawProjectRoot)
    const [canonicalProjectRoot, targetLinkStats] = await Promise.all([
      realpath(resolvedProjectRoot),
      lstat(resolvedPath),
    ])
    if (targetLinkStats.isSymbolicLink()) {
      throw new Error('Sparse file access does not follow a file symlink.')
    }
    const canonicalPath = await realpath(resolvedPath)
    const relativePath = path.relative(canonicalProjectRoot, canonicalPath)
    if (relativePath === '' || relativePath.startsWith(`..${path.sep}`) || relativePath === '..' || path.isAbsolute(relativePath)) {
      throw new Error('File is outside the canonical project scope.')
    }
    const stats = await stat(canonicalPath)
    if (!stats.isFile()) {
      throw new Error('Sparse file access requires a regular file.')
    }
    return { canonicalPath, canonicalProjectRoot, stats }
  }
}
