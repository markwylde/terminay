import { expect, test } from './fixtures'
import { fileExplorerItem, openFileExplorer, selectFileView, setProjectRoot } from './support/ui'

test('Explorer opens Markdown and MDX on the Document view and other files in Text', async ({
  createWorkspace,
  mainWindow,
}) => {
  const workspace = await createWorkspace({
    name: 'markdown-opens-documentation',
    seed: {
      files: {
        'README.md': '# Read me\n\nPlain document body.\n',
        'guide.mdx': '# MDX guide\n\nAn MDX body.\n',
        'app.ts': 'export const answer = 42\n',
      },
    },
  })
  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  const editor = mainWindow.locator('.documentation-editor:visible')
  const switcher = mainWindow.locator('.file-mode-switcher:visible')
  const tabs = switcher.getByRole('tab')
  const activeTab = mainWindow.locator('.file-mode-switcher__button--active:visible')

  await fileExplorerItem(mainWindow, 'README.md').dblclick()
  await expect(editor).toContainText('Plain document body.')
  await expect(switcher).toBeVisible()
  await expect(tabs.first()).toHaveText('Document')
  await expect(activeTab).toHaveText('Document')

  await fileExplorerItem(mainWindow, 'guide.mdx').dblclick()
  await expect(editor).toContainText('An MDX body.')
  await expect(activeTab).toHaveText('Document')

  await fileExplorerItem(mainWindow, 'app.ts').dblclick()
  await expect(activeTab).toHaveText('Text')
  await expect(editor).toHaveCount(0)
  await expect(switcher.getByRole('tab', { name: 'Document' })).toHaveCount(0)
  await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(3)
})

// @covers documentation-sidebar-and-editor: Autosave scope and failure retry
test('leaving Document saves its edits, and reopening keeps the chosen view', async ({
  createWorkspace,
  mainWindow,
}) => {
  const workspace = await createWorkspace({
    name: 'markdown-document-tab',
    seed: { files: { 'README.md': '# Read me\n\nSource toggle body.\n' } },
  })
  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'README.md').dblclick()
  const editor = mainWindow.locator('.documentation-editor:visible')
  await editor.getByText('Source toggle body.', { exact: true }).click()
  await mainWindow.keyboard.press('End')
  await mainWindow.keyboard.type(' Edited')

  // Text is reached from the same panel, after the edit is on disk.
  await selectFileView(mainWindow, 'Text')
  await expect(editor).toHaveCount(0)
  await expect(mainWindow.locator('.file-text-viewer')).toContainText('Source toggle body. Edited')
  expect(await workspace.readText('README.md')).toContain('Source toggle body. Edited')

  // Reopening from Explorer focuses the panel and keeps Text.
  await fileExplorerItem(mainWindow, 'README.md').dblclick()
  await expect(mainWindow.locator('.file-mode-switcher__button--active:visible')).toHaveText('Text')
  await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(1)

  await selectFileView(mainWindow, 'Document')
  await expect(editor).toContainText('Source toggle body. Edited')
  await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(1)
})

const commentedReadme = `<!-- markdownlint-disable MD033 -->
# Product

<!-- Generated section: do not edit by hand -->

Plain document body with an <!-- inline --> comment.

- First item <!-- note -->
- Second item
`

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('a Markdown file with HTML comments opens in Document and keeps them on save', async ({
  createWorkspace,
  mainWindow,
}, testInfo) => {
  const workspace = await createWorkspace({
    name: 'markdown-html-comments',
    seed: { files: { 'PRODUCT.md': commentedReadme } },
  })
  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'PRODUCT.md').dblclick()
  const editor = mainWindow.locator('.documentation-editor:visible')
  await expect(editor).toBeVisible()
  // Let the editor settle on whatever it renders before capturing it.
  await expect(editor.locator('.documentation-editor__content, .documentation-editor__status').first()).toBeVisible()
  await mainWindow.screenshot({ path: testInfo.outputPath('screenshots', 'document-view.png') })

  await expect(editor).not.toContainText('Editor parser error')
  await expect(editor.getByRole('heading', { name: 'Product' })).toBeVisible()
  await expect(editor).toContainText('Plain document body with an')
  await expect(editor.locator('.documentation-raw-html', { hasText: '<!-- Generated section: do not edit by hand -->' })).toBeVisible()

  await editor.getByText('Second item', { exact: true }).click()
  await mainWindow.keyboard.press('End')
  await mainWindow.keyboard.type(' edited')
  await selectFileView(mainWindow, 'Text')
  await expect(mainWindow.locator('.file-text-viewer')).toContainText('Second item edited')
  const saved = await workspace.readText('PRODUCT.md')
  for (const comment of [
    '<!-- markdownlint-disable MD033 -->',
    '<!-- Generated section: do not edit by hand -->',
    '<!-- inline -->',
    '<!-- note -->',
  ])
    expect(saved).toContain(comment)

  await selectFileView(mainWindow, 'Preview')
  const preview = mainWindow.locator('.file-preview-markdown:visible')
  await expect(preview).toContainText('Plain document body with an')
  await expect(preview).not.toContainText('<!--')
  await expect(preview).not.toContainText('Generated section')
  await mainWindow.screenshot({ path: testInfo.outputPath('screenshots', 'preview-view.png') })
})
