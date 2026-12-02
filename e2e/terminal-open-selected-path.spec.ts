import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { runShellCommand } from './support/terminal-input'
import { contextMenuItem, setProjectRoot } from './support/ui'

// A 1×1 PNG, so the read-only tab has an image to preview.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function activeTerminal(page: Page) {
  return page.locator('.project-workspace--active .terminal-panel:visible').first()
}

/** Print one line, select the row that shows it, and open the terminal menu on it. */
async function selectPrintedLine(page: Page, line: string, cwd: string): Promise<void> {
  const marker = `open-path-${Date.now().toString(36)}`
  await runShellCommand(page, `cd '${cwd}' && clear && printf '%s\\n' ${marker} '${line}'`)
  const panel = activeTerminal(page)
  const rows = panel.locator('.xterm-rows > div')
  // The printed row is the one after the marker row; the echoed command holds both.
  const row = rows.filter({ hasText: new RegExp(`^\\s*${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).last()
  await expect(row).toBeVisible({ timeout: 10_000 })
  await row.click({ clickCount: 3 })
  await row.click({ button: 'right' })
}

test.describe('opening a selected path from the terminal', () => {
  let outside: string

  test.beforeEach(async () => {
    outside = await mkdtemp(join(tmpdir(), 'terminay-e2e-open-path-'))
  })

  test.afterEach(async () => {
    await rm(outside, { force: true, recursive: true })
  })

  test('a file outside the project opens read-only, once', async ({ createWorkspace, mainWindow }, testInfo) => {
    const workspace = await createWorkspace({ name: 'open-path-outside', seed: { files: { 'notes.txt': 'inside\n' } } })
    await setProjectRoot(mainWindow, workspace.rootDir)
    await mkdir(join(outside, 'drops'), { recursive: true })
    const image = join(outside, 'drops', 'shot.png')
    await writeFile(image, PNG)

    await selectPrintedLine(mainWindow, image, workspace.rootDir)
    await expect(contextMenuItem(mainWindow, 'Open in tab')).toBeVisible()
    await mainWindow.screenshot({ path: testInfo.outputPath('open-in-tab-menu.png') })
    await contextMenuItem(mainWindow, 'Open in tab').click()

    const grantBanner = mainWindow.locator('[data-file-panel-grant="read-only"]')
    await expect(grantBanner).toBeVisible()
    await expect(grantBanner).toContainText('Read-only')
    await expect(grantBanner).toContainText('shot.png')
    await expect(mainWindow.locator('.file-panel img')).toBeVisible()
    await expect(mainWindow.getByRole('tab', { name: 'Diff', exact: true })).toHaveCount(0)
    await mainWindow.screenshot({ path: testInfo.outputPath('read-only-image-tab.png') })

    // Opening the same file again focuses the tab it already has.
    await mainWindow.locator('.dv-tab').filter({ hasText: /^\s*(?!shot\.png)/ }).first().click()
    await selectPrintedLine(mainWindow, image, workspace.rootDir)
    await contextMenuItem(mainWindow, 'Open in tab').click()
    await expect(mainWindow.locator('[data-file-panel-grant="read-only"]')).toHaveCount(1)
  })

  test('a text file outside the project cannot be edited', async ({ createWorkspace, mainWindow }) => {
    const workspace = await createWorkspace({ name: 'open-path-readonly-text' })
    await setProjectRoot(mainWindow, workspace.rootDir)
    const log = join(outside, 'build.log')
    await writeFile(log, 'build output\n')

    await selectPrintedLine(mainWindow, log, workspace.rootDir)
    await contextMenuItem(mainWindow, 'Open in tab').click()
    await expect(mainWindow.locator('[data-file-panel-grant="read-only"]')).toBeVisible()
    await mainWindow.getByRole('tab', { name: 'Text', exact: true }).click()
    await expect(mainWindow.locator('.monaco-editor')).toBeVisible()
    await mainWindow.locator('.monaco-editor .view-lines').click()
    await mainWindow.keyboard.type('changed')
    await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'false')
  })

  test('a relative path inside the project opens the editable tab', async ({ createWorkspace, mainWindow }, testInfo) => {
    const workspace = await createWorkspace({ name: 'open-path-inside', seed: { files: { 'notes.txt': 'hello from the project\n' } } })
    await setProjectRoot(mainWindow, workspace.rootDir)

    await selectPrintedLine(mainWindow, 'notes.txt', workspace.rootDir)
    await contextMenuItem(mainWindow, 'Open in tab').click()

    await expect(mainWindow.locator('.file-panel')).toBeVisible()
    await expect(mainWindow.locator('.file-panel')).toContainText('hello from the project')
    await expect(mainWindow.locator('[data-file-panel-grant="read-only"]')).toHaveCount(0)
    await mainWindow.screenshot({ path: testInfo.outputPath('editable-project-tab.png') })
  })

  test('a path that is not a file shows a notice and opens nothing', async ({ createWorkspace, mainWindow }, testInfo) => {
    const workspace = await createWorkspace({ name: 'open-path-missing' })
    await setProjectRoot(mainWindow, workspace.rootDir)
    const missing = join(outside, 'missing.txt')

    await selectPrintedLine(mainWindow, missing, workspace.rootDir)
    await contextMenuItem(mainWindow, 'Open in tab').click()

    const notice = activeTerminal(mainWindow).locator('[data-terminal-open-path-notice]')
    await expect(notice).toBeVisible()
    await expect(notice).toContainText("Can't open it")
    await expect(mainWindow.locator('.file-panel')).toHaveCount(0)
    await mainWindow.screenshot({ path: testInfo.outputPath('open-path-notice.png') })
    await notice.getByRole('button', { name: 'Dismiss' }).click()
    await expect(notice).toHaveCount(0)
  })

  test('prose is not offered as a path', async ({ createWorkspace, mainWindow }) => {
    const workspace = await createWorkspace({ name: 'open-path-prose' })
    await setProjectRoot(mainWindow, workspace.rootDir)

    await selectPrintedLine(mainWindow, 'hello', workspace.rootDir)
    await expect(contextMenuItem(mainWindow, 'Copy')).toBeVisible()
    await expect(contextMenuItem(mainWindow, 'Open in tab')).toHaveCount(0)
  })
})
