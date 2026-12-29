import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './support/browser-workspace'
import { activateDockTab, fileExplorerItem, openFileExplorer, selectFileView, setMonacoValue, setProjectRoot } from './support/ui'

// @covers file-viewer: Opening files and folders
// @covers workspace-status-bar: Focused file summary
test('file viewer edits and saves text files without duplicating tabs', async ({
  createWorkspace,
  mainWindow,
}) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-core',
    seed: {
      files: {
        'notes.txt': 'hello from preview\n',
      },
    },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'notes.txt').dblclick()
  await selectFileView(mainWindow, 'Preview')
  await expect(mainWindow.locator('.file-preview-text')).toContainText('hello from preview')

  // The window status bar, not the panel, carries the file's name and size.
  const fileSummary = mainWindow.locator('.workspace-status-bar')
  await expect(fileSummary.getByTestId('workspace-status-bar-file')).toContainText('notes.txt')
  await expect(fileSummary.locator('.workspace-status-bar__file-size')).toHaveText('19 B')
  await expect(fileSummary.locator('.workspace-status-bar__file-unsaved')).toHaveCount(0)
  await expect(mainWindow.locator('.file-status-bar')).toHaveCount(0)

  await mainWindow.getByRole('tab', { name: 'Text', exact: true }).click()
  await expect(mainWindow.locator('.monaco-editor')).toBeVisible()
  await setMonacoValue(mainWindow, 'saved through viewer\n')
  await expect(fileSummary.locator('.workspace-status-bar__file-unsaved')).toBeVisible()
  await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'true')

  await activateDockTab(mainWindow, 'notes.txt')
  await mainWindow.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => workspace.readText('notes.txt')).toBe('saved through viewer\n')

  await fileExplorerItem(mainWindow, 'notes.txt').dblclick()
  await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(1)
})

// @covers file-viewer: Initial load failure surface
test('file viewer replaces an out-of-scope loading failure with a retryable error', async ({
  createWorkspace,
  mainWindow,
}) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-load-error',
    seed: { files: { 'inside.txt': 'inside project\n' } },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await mainWindow.evaluate(() => {
    window.dispatchEvent(new CustomEvent('terminay-open-file', {
      detail: { path: '/terminay-e2e-outside-project/missing.txt' },
    }))
  })

  const alert = mainWindow.getByRole('alert').filter({ hasText: 'Unable to load file' })
  await expect(alert).toContainText('file path is outside the project root')
  await alert.getByRole('button', { name: 'Retry' }).click()
  await expect(alert).toContainText('file path is outside the project root')
  await expect(mainWindow.locator('.file-panel--loading')).toHaveCount(0)
})

// @covers file-viewer: HEX mode
test('HEX edits share dirty state and survive Text mode switches', async ({
  createWorkspace,
  mainWindow,
}) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-hex-draft',
    seed: {
      files: {
        'bytes.txt': 'hello world\n',
      },
    },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)
  await fileExplorerItem(mainWindow, 'bytes.txt').dblclick()
  await selectFileView(mainWindow, 'HEX')

  const firstByte = mainWindow.getByLabel('Byte 00000000')
  const fourthByte = mainWindow.getByLabel('Byte 00000003')
  await firstByte.fill('48')
  await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'true')

  await firstByte.click()
  await fourthByte.click({ modifiers: ['Shift'] })
  await expect(mainWindow.locator('.file-hex-row__byte--selected')).toHaveCount(4)
  await expect(mainWindow.locator('.file-hex-viewer__header')).toContainText('Selected 0x0–0x3')

  await mainWindow.getByRole('button', { name: 'Columns: Auto' }).click()
  await mainWindow.getByRole('menuitemradio', { name: '8', exact: true }).click()
  await expect(mainWindow.getByRole('button', { name: 'Columns: 8' })).toBeVisible()
  await expect(mainWindow.locator('.file-hex-row__bytes').first().locator('input')).toHaveCount(8)

  await mainWindow.getByRole('tab', { name: 'Text', exact: true }).click()
  await expect
    .poll(() =>
      mainWindow.evaluate(() => {
        const monacoApi = (window as Window & {
          monaco?: { editor?: { getModels: () => Array<{ getValue: () => string }> } }
        }).monaco
        return monacoApi?.editor?.getModels()?.at(-1)?.getValue() ?? ''
      }),
    )
    .toBe('Hello world\n')
  await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'true')

  await selectFileView(mainWindow, 'HEX')
  await expect(mainWindow.getByLabel('Byte 00000000')).toHaveValue('48')
  await activateDockTab(mainWindow, 'bytes.txt')
  await mainWindow.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => workspace.readText('bytes.txt')).toBe('Hello world\n')
  await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'false')
})

test('preview syntax highlights tsx files', async ({ createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-preview-highlight',
    seed: {
      files: {
        'component.tsx': 'export function Example() {\n  return <div className="demo">hello</div>\n}\n',
      },
    },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'component.tsx').dblclick()
  await selectFileView(mainWindow, 'Preview')
  await expect(mainWindow.locator('.file-preview-text')).toContainText('export function Example()')
  await expect(mainWindow.locator('.file-code-block__line-number').first()).toHaveText('1')
  await expect(mainWindow.locator('.file-preview-text .file-token--keyword', { hasText: 'export' }).first()).toBeVisible()
  await expect(mainWindow.locator('.file-preview-text .file-token--tag-name', { hasText: 'div' }).first()).toBeVisible()
  await expect(mainWindow.locator('.file-preview-text .file-token--attribute-name', { hasText: 'className' }).first()).toBeVisible()
})

test('yaml and yml files are highlighted in preview and text modes', async ({ createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-yaml-highlight',
    seed: {
      files: {
        'compose.yml': 'services:\n  app:\n    image: node:22\n    environment:\n      ENABLED: true\n',
        'settings.yaml': 'name: terminay\nretries: 3\n# deploy settings\n',
      },
    },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'compose.yml').dblclick()
  await selectFileView(mainWindow, 'Preview')
  await expect(mainWindow.locator('.file-preview-text')).toContainText('services:')
  await expect(mainWindow.locator('.file-preview-text .file-token--property', { hasText: 'services' }).first()).toBeVisible()
  await expect(mainWindow.locator('.file-preview-text .file-token--keyword', { hasText: 'true' }).first()).toBeVisible()

  await mainWindow.getByRole('tab', { name: 'Text', exact: true }).click()
  await expect(mainWindow.locator('.monaco-editor')).toBeVisible()
  await expect.poll(() => getActiveMonacoLanguage(mainWindow)).toBe('yaml')
  await expect.poll(() => getActiveMonacoText(mainWindow)).toContain('services:')

  await fileExplorerItem(mainWindow, 'settings.yaml').dblclick()
  await mainWindow.getByRole('tab', { name: 'Text', exact: true }).click()
  await expect.poll(() => getActiveMonacoLanguage(mainWindow)).toBe('yaml')
})

// @covers file-viewer: HEX mode
test('binary files fall back to HEX and save edited bytes', async ({ createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-binary',
    seed: {
      files: {
        'payload.bin': Buffer.from([0x00, 0x41, 0xff, 0x42]),
      },
    },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'payload.bin').dblclick()
  await expect(mainWindow.locator('.file-hex-viewer')).toBeVisible()
  await expect(mainWindow.locator('.file-hex-viewer__header')).toContainText('Offset')
  const byte = mainWindow.getByLabel('Byte 00000001')
  await expect(byte).toHaveValue('41')
  await byte.fill('FE')
  await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'true')
  await activateDockTab(mainWindow, 'payload.bin')
  await mainWindow.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => readFile(join(workspace.rootDir, 'payload.bin'))).toEqual(Buffer.from([0x00, 0xfe, 0xff, 0x42]))
  await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'false')
})

// @covers file-viewer: HEX mode
test('HEX uses byte offsets that include the text file BOM', async ({ createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-hex-bom',
    seed: { files: { 'bom.txt': '\uFEFFhello\n' } },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)
  await fileExplorerItem(mainWindow, 'bom.txt').dblclick()
  await expect(mainWindow.locator('.monaco-editor')).toBeVisible()
  await expect.poll(() => getActiveMonacoText(mainWindow)).toBe('hello\n')
  await selectFileView(mainWindow, 'HEX')
  await expect(mainWindow.getByLabel('Byte 00000000')).toHaveValue('EF')
  const byte = mainWindow.getByLabel('Byte 00000003')
  await expect(byte).toHaveValue('68')
  await byte.fill('48')
  await activateDockTab(mainWindow, 'bom.txt')
  await mainWindow.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => workspace.readText('bom.txt')).toBe('\uFEFFHello\n')
  await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'false')

  await mainWindow.getByLabel('Byte 00000002').fill('BE')
  await mainWindow.getByRole('tab', { name: 'Text', exact: true }).click()
  await expect.poll(() => getActiveMonacoText(mainWindow)).toBe('\uFEFEHello\n')
  await setMonacoValue(mainWindow, 'Hello\n')
  await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'true')
  await mainWindow.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => workspace.readText('bom.txt')).toBe('Hello\n')
  await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'false')
})

test('unknown extensions with text content open in Text and keep HEX in the More views menu', async ({
  createWorkspace,
  mainWindow,
}) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-unknown-extension',
    seed: {
      files: {
        'notes.customunknown': 'this extension is still text\n',
      },
    },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'notes.customunknown').dblclick()
  await expect(mainWindow.locator('.monaco-editor')).toBeVisible()
  await expect.poll(() => getActiveMonacoText(mainWindow)).toContain('this extension is still text')

  // Views that cannot show the file are left out rather than greyed.
  await expect(mainWindow.getByRole('tab', { name: 'Text', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(mainWindow.getByRole('tab', { name: 'Preview', exact: true })).toHaveCount(0)
  await expect(mainWindow.getByRole('tab', { name: 'HEX', exact: true })).toHaveCount(0)

  await selectFileView(mainWindow, 'HEX')
  await expect(mainWindow.locator('.file-hex-viewer')).toBeVisible()
  await mainWindow.getByRole('tab', { name: 'Text', exact: true }).click()
  await expect(mainWindow.getByRole('tab', { name: 'HEX', exact: true })).toHaveCount(0)
})

test('a file opened for a diff it does not have opens in its default view', async ({
  createWorkspace,
  mainWindow,
}) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-diff-unavailable',
    seed: {
      files: {
        'untracked.ts': 'export const answer = 42\n',
      },
    },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await mainWindow.evaluate((path) => {
    window.dispatchEvent(
      new CustomEvent('terminay-open-file', { detail: { initialMode: 'diff', path } }),
    )
  }, `${workspace.rootDir}/untracked.ts`)

  await expect(mainWindow.locator('.monaco-editor')).toBeVisible()
  await expect(mainWindow.locator('.file-hex-viewer')).toHaveCount(0)
  await expect(mainWindow.getByRole('tab', { name: 'Text', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(mainWindow.getByRole('tab', { name: 'Diff', exact: true })).toBeDisabled()
  await expect(mainWindow.getByRole('tab', { name: 'Diff', exact: true })).toHaveAttribute('title', /Git/)
})

async function getActiveMonacoLanguage(page: Parameters<typeof setProjectRoot>[0]) {
  return page.evaluate(() => {
    const monacoApi = (window as Window & {
      monaco?: {
        editor?: {
          getModels: () => Array<{ getLanguageId: () => string }>
        }
      }
    }).monaco

    return monacoApi?.editor?.getModels()?.at(-1)?.getLanguageId() ?? ''
  })
}

async function getActiveMonacoText(page: Parameters<typeof setProjectRoot>[0]) {
  return page.evaluate(() => {
    const monacoApi = (window as Window & {
      monaco?: {
        editor?: {
          getModels: () => Array<{ getValue: () => string }>
        }
      }
    }).monaco

    return monacoApi?.editor?.getModels()?.at(-1)?.getValue() ?? ''
  })
}
