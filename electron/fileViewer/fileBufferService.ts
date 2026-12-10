import {
  type SparseFileSaveRequest,
  type SparseFileSaveResult,
  saveSparseFile,
} from '../../packages/server-core/src/fileService/sparseSave'
import { normalizeFileViewerPath } from './pathUtils'

/**
 * The embedded server's bounded sparse save (`file.saveSparse`). Paths may be
 * home-relative here; the shared server-core writer applies the edits through
 * a temporary file and an atomic rename of the canonical path.
 */
export class FileBufferService {
  constructor(private readonly getHomePath: () => string) {}

  normalizePath(rawPath: string): string {
    return normalizeFileViewerPath(rawPath, this.getHomePath())
  }

  saveSparseFile(payload: SparseFileSaveRequest): Promise<SparseFileSaveResult> {
    return saveSparseFile({
      ...payload,
      path: this.normalizePath(payload.path),
      projectRoot: this.normalizePath(payload.projectRoot),
    })
  }
}
