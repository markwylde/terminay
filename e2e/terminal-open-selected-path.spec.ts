import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { runShellCommand } from './support/terminal-input'
import { contextMenuItem, setProjectRoot } from './support/ui'

// A 240×140 gradient PNG, so the read-only tab has a visible image to preview.
function gradientPng(width = 240, height = 140): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (bytes: Buffer) => {
    let c = 0xffffffff
    for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc(body))
    return Buffer.concat([length, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1)
    for (let x = 0; x < width; x++) {
      rows.set([Math.round((x / width) * 255), 120, Math.round((y / height) * 255)], row + 1 + x * 3)
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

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
  // xterm draws its screen over the rows and selects from pointer events on
  // it, so select the way a user does: triple-click the line, then right-click it.
  const box = await row.boundingBox()
  if (!box) throw new Error('The printed row has no geometry')
  const x = box.x + 8
  const y = box.y + box.height / 2
  await page.mouse.click(x, y, { clickCount: 3 })
  await page.mouse.click(x, y, { button: 'right' })
}

test.describe('opening a selected path from the terminal', () => {
  let outside: string

  test.beforeEach(async () => {
    outside = await mkdtemp(join(tmpdir(), 'terminay-e2e-open-path-'))
  })

  test.afterEach(async () => {
    await rm(outside, { force: true, recursive: true })
  })

  // @covers terminal-workspace: Opening the resolved file
  // @covers file-viewer: Read-only file tabs
  // @covers file-viewer: Grant tab presentation
  test('a file outside the project opens read-only, once', async ({ createWorkspace, mainWindow }, testInfo) => {
    const workspace = await createWorkspace({ name: 'open-path-outside', seed: { files: { 'notes.txt': 'inside\n' } } })
    await setProjectRoot(mainWindow, workspace.rootDir)
    await mkdir(join(outside, 'drops'), { recursive: true })
    const image = join(outside, 'drops', 'shot.png')
    await writeFile(image, gradientPng())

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

  // @covers file-viewer: Read-only file tabs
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

  // @covers file-viewer: Grant tab presentation
  test('a Markdown file outside the project opens in Preview with no Documentation editor', async ({ createWorkspace, mainWindow }, testInfo) => {
    const workspace = await createWorkspace({ name: 'open-path-markdown' })
    await setProjectRoot(mainWindow, workspace.rootDir)
    await writeFile(join(outside, 'neighbour.md'), '# Neighbour\n')
    const notes = join(outside, 'NOTES.md')
    await writeFile(notes, '# Release notes\n\nSee [the neighbour](./neighbour.md).\n')

    await selectPrintedLine(mainWindow, notes, workspace.rootDir)
    await contextMenuItem(mainWindow, 'Open in tab').click()

    await expect(mainWindow.locator('[data-file-panel-grant="read-only"]')).toBeVisible()
    const panel = mainWindow.locator('.file-panel')
    await expect(panel.getByRole('heading', { name: 'Release notes' })).toBeVisible()
    await expect(mainWindow.getByRole('tab', { name: 'Preview', exact: true })).toHaveAttribute('aria-selected', 'true')
    for (const view of ['Document', 'Diff', 'Tasks']) {
      await expect(mainWindow.getByRole('tab', { name: view, exact: true })).toHaveCount(0)
    }
    // A link to a sibling file opens nothing.
    await panel.getByRole('link', { name: 'the neighbour' }).click()
    await expect(mainWindow.locator('.dv-tab').filter({ hasText: 'neighbour.md' })).toHaveCount(0)
    await mainWindow.screenshot({ path: testInfo.outputPath('read-only-markdown-tab.png') })
  })

  // @covers terminal-workspace: Opening the resolved file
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

  // @covers terminal-workspace: Opening the resolved file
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

  // @covers terminal-workspace: Offering Open in tab for a selected path
  test('prose is not offered as a path', async ({ createWorkspace, mainWindow }) => {
    const workspace = await createWorkspace({ name: 'open-path-prose' })
    await setProjectRoot(mainWindow, workspace.rootDir)

    await selectPrintedLine(mainWindow, 'hello', workspace.rootDir)
    await expect(contextMenuItem(mainWindow, 'Copy')).toBeVisible()
    await expect(contextMenuItem(mainWindow, 'Open in tab')).toHaveCount(0)
  })
})
