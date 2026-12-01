import { Actions, Button, CardPart, Form, formatSize, Section } from '@terminay/design-system'
import type { FileViewerEngine } from '../../types/fileViewer'
import { MAX_MONACO_FILE_BYTES } from '../../services/fileViewer/capabilities'

type FileLargeFileChooserProps = {
  fileName: string
  fileSize: number
  onChoose: (engine: Exclude<FileViewerEngine, 'auto'>) => void
}

export function FileLargeFileChooser({
  fileName,
  fileSize,
  onChoose,
}: FileLargeFileChooserProps) {
  const maxMonacoFileSize = formatSize(MAX_MONACO_FILE_BYTES)

  return (
    <div className="large-file-open-chooser" data-large-file-chooser="true">
      <Section title="Large file">
        <Form card label="Large file">
          <CardPart
            label={`${fileName} is ${formatSize(fileSize)}. Choose how to open it`}
            help={`Performant keeps the viewer lighter and renders lazily. Monaco opens the full editor and uses more memory. Files above ${maxMonacoFileSize} stay in Performant, so the editor never loads an unbounded text model.`}
          >
            <Actions>
              <Button kind="primary" onClick={() => onChoose('performant')}>
                Performant
              </Button>
              <Button onClick={() => onChoose('monaco')}>Monaco</Button>
            </Actions>
          </CardPart>
        </Form>
      </Section>
    </div>
  )
}
