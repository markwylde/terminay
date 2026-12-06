import { EmptyState } from '@terminay/design-system'
import { detectPreviewKind } from '../../../services/fileViewer'
import type { FileInfo } from '../../../types/fileViewer'
import { isHighlightedCodeLanguage, languageFromFilePath, renderHighlightedCodeBlock } from '../codeHighlight'
import { HtmlPreview, type HtmlPreviewResources } from '../preview/HtmlPreview'
import { ImagePreview } from '../preview/ImagePreview'
import { MarkdownPreview } from '../preview/MarkdownPreview'
import { PdfPreview } from '../preview/PdfPreview'

type PreviewViewerProps = {
  file: FileInfo
  /** How an HTML preview reads the project files its page refers to. */
  htmlResources?: HtmlPreviewResources
  previewSourceUrl?: string | null
  /** The panel's project (folder) root, so a Markdown link that begins with `/`
   * resolves against it rather than the app origin (issue #778). */
  projectRoot?: string
  /** A grant tab: content only through the server, and no neighbouring files
   * (ADR-0160). */
  readOnly?: boolean
  text: string
}

export function PreviewViewer({ file, htmlResources, previewSourceUrl, projectRoot, readOnly, text }: PreviewViewerProps) {
  const previewKind = file.viewerCapabilities?.previewKind ?? detectPreviewKind(file)
  const fileUrl = previewSourceUrl ?? (readOnly ? null : `file://${file.path}`)
  const basePath = file.path.replace(/[/\\][^/\\]+$/, '')
  const language = languageFromFilePath(file.path)

  switch (previewKind) {
    case 'image':
      return fileUrl === null ? <PreviewUnavailable /> : <ImagePreview src={fileUrl} />
    case 'markdown':
      return <MarkdownPreview text={text} basePath={basePath} localLinks={!readOnly} projectRoot={projectRoot} />
    case 'pdf':
      return fileUrl === null ? <PreviewUnavailable /> : <PdfPreview src={fileUrl} />
    case 'html':
      return <HtmlPreview name={file.name} resources={readOnly ? undefined : htmlResources} text={text} />
    case 'text':
      return (
        <pre className={`file-preview-text${isHighlightedCodeLanguage(language) ? ' file-preview-text--highlighted' : ''}`}>
          {renderHighlightedCodeBlock(text, file.path)}
        </pre>
      )
    case 'hex':
    case 'unsupported':
      return (
        <div className="file-preview-unsupported">
          <EmptyState text="Preview is not available for this file." />
        </div>
      )
  }
}

function PreviewUnavailable() {
  return (
    <div className="file-preview-unsupported">
      <EmptyState text="Preview is not available for this file." />
    </div>
  )
}
