import type { FileInfo, FileViewerEngine, FileViewerMode } from '../../types/fileViewer'

export type FilePanelInstanceParams = {
  color?: string
  diffLayout?: 'side-by-side' | 'unified'
  emoji?: string
  fileInfo?: FileInfo
  filePath: string
  /** The project folder whose workspace shows this tab. */
  folderId?: string
  /** A terminal-path read grant (ADR-0160). With it the tab is read-only and
   * `projectRoot` is the file's own directory. */
  grantId?: string
  initialMode?: FileViewerMode
  inheritsProjectColor?: boolean
  isDirty?: boolean
  isFocused?: boolean
  onSave?: () => Promise<boolean>
  preferredEngine?: FileViewerEngine
  projectColor?: string
  projectRoot: string
}
