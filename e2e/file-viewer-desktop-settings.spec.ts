import { expect, test } from './fixtures'
import { fileExplorerItem, openFileExplorer, setProjectRoot } from './support/ui'

// @covers file-viewer: Default view by file type
test('custom extension defaults choose the first file viewer tab', async ({ appHarness, createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-custom-extension-default',
    seed: {
      files: {
        'notes.e2etext': 'open me in text mode\n',
      },
    },
  })

  const settingsWindow = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'file-viewer-refresh' })
  await settingsWindow.getByRole('button', { name: 'Add extension' }).click()
  const row = settingsWindow.locator('.settings-custom-extensions__item').last()
  await row.getByLabel('File extension').fill('.e2etext')
  await row.getByLabel('File extension').press('Enter')
  await expect(settingsWindow.locator('.settings-status')).toContainText('Saved')
  await settingsWindow.close()

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'notes.e2etext').dblclick()
  await expect(mainWindow.locator('.monaco-editor')).toBeVisible()
  await expect(mainWindow.locator('.monaco-editor .view-lines')).toContainText('open me in text mode')
  await expect(mainWindow.getByRole('tab', { name: 'Text', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(mainWindow.getByRole('button', { name: 'More views' })).toBeVisible()
})
