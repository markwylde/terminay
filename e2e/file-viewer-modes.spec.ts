import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, test } from './support/browser-workspace'
import { chooseOption } from './support/settings'
import { fileExplorerItem, openFileExplorer, selectFileView, setProjectRoot, leaveDocumentView } from './support/ui'

const execFileAsync = promisify(execFile)

// @covers file-viewer: Preview mode content types
// @covers file-viewer: View modes
test('file viewer supports markdown image pdf hex and diff modes', async ({ createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-modes',
    seed: {
      files: {
        'README.md': '# Markdown Title\n\nThis is **rendered**.\n\n* [] pending\n* [x] complete\n',
        'doc.pdf': Buffer.from(
          '%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 50 120 Td (Hello PDF) Tj ET\nendstream\nendobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
          'utf8',
        ),
        'diff-target.tsx': 'export function Example() {\n  return <div className="start">old</div>\n}\n',
        'large-diff.txt': `${Array.from({ length: 600 }, (_, index) => `before ${index}`).join('\n')}\n`,
        'pixel.png': Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9pJsteUAAAAASUVORK5CYII=',
          'base64',
        ),
        'switch.txt': 'switch me\n',
      },
    },
  })

  await execFileAsync('git', ['init'], { cwd: workspace.rootDir })
  await execFileAsync('git', ['config', 'user.email', 'e2e@example.com'], { cwd: workspace.rootDir })
  await execFileAsync('git', ['config', 'user.name', 'E2E'], { cwd: workspace.rootDir })
  await execFileAsync('git', ['add', 'diff-target.tsx', 'large-diff.txt'], { cwd: workspace.rootDir })
  await execFileAsync('git', ['commit', '-m', 'initial'], { cwd: workspace.rootDir })
  await workspace.writeText(
    'diff-target.tsx',
    'export function Example() {\n  const label = "new"\n  return <div className="updated">{label}</div>\n}\n',
  )
  await workspace.writeText(
    'large-diff.txt',
    `${Array.from({ length: 600 }, (_, index) => `after ${index}`).join('\n')}\n`,
  )

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'README.md').dblclick()
  await leaveDocumentView(mainWindow)
  await expect(mainWindow.locator('.file-preview-markdown')).toContainText('Markdown Title')
  await expect(mainWindow.locator('.file-preview-markdown input[type="checkbox"]')).toHaveCount(2)
  await expect(mainWindow.locator('.file-preview-markdown input[type="checkbox"]').first()).not.toBeChecked()
  await expect(mainWindow.locator('.file-preview-markdown input[type="checkbox"]').nth(1)).toBeChecked()

  await fileExplorerItem(mainWindow, 'pixel.png').dblclick()
  await expect(mainWindow.locator('.file-preview-image__asset')).toBeVisible()

  await fileExplorerItem(mainWindow, 'doc.pdf').dblclick()
  await expect(mainWindow.locator('.file-preview-pdf canvas')).toBeVisible()

  await fileExplorerItem(mainWindow, 'switch.txt').dblclick()
  await selectFileView(mainWindow, 'HEX')
  await expect(mainWindow.locator('.file-hex-viewer')).toBeVisible()
  const hexBytes = mainWindow.locator('.file-hex-viewer__byte')
  await hexBytes.first().click()
  await hexBytes.nth(3).click({ modifiers: ['Shift'] })
  await expect(mainWindow.locator('.file-hex-viewer__selection')).toContainText('Selected 4 bytes')
  await mainWindow.getByRole('tab', { name: 'Preview', exact: true }).click()
  await expect(mainWindow.locator('.file-preview-text')).toContainText('switch me')

  await fileExplorerItem(mainWindow, 'diff-target.tsx').dblclick()
  await mainWindow.getByRole('tab', { name: 'Diff', exact: true }).click()
  await expect(mainWindow.locator('.file-diff-viewer')).toBeVisible()
  await expect(mainWindow.locator('.file-diff-viewer')).toContainText('const label = "new"')
  await mainWindow.getByRole('button', { name: /^Layout: / }).click()
  await mainWindow.getByRole('menuitemradio', { name: 'Unified', exact: true }).click()
  await expect(mainWindow.getByRole('button', { name: 'Layout: Unified' })).toBeVisible()
  await expect(mainWindow.locator('.file-diff-viewer--unified')).toBeVisible()
  await expect(mainWindow.locator('[data-testid="file-diff-virtual-surface"]')).toBeVisible()
  await expect(mainWindow.locator('.file-diff-viewer .file-token--keyword', { hasText: 'const' })).toHaveCount(1)
  await expect(mainWindow.locator('.file-diff-viewer .file-token--string', { hasText: '"new"' })).toHaveCount(1)
  await expect(mainWindow.locator('.file-diff-viewer .file-token--tag-name', { hasText: 'div' }).first()).toBeVisible()
  await mainWindow.getByRole('button', { name: 'Layout: Unified' }).click()
  await mainWindow.getByRole('menuitemradio', { name: 'Side by side', exact: true }).click()
  await expect(mainWindow.getByRole('button', { name: 'Layout: Side by side' })).toBeVisible()
  await expect(mainWindow.locator('.file-diff-grid-row').first()).toBeVisible()
  await mainWindow.getByRole('button', { name: /^Layout: / }).click()
  await mainWindow.getByRole('menuitemradio', { name: 'Unified', exact: true }).click()
  await expect(mainWindow.getByRole('button', { name: 'Layout: Unified' })).toBeVisible()
  await expect(mainWindow.locator('.file-diff-row').first()).toBeVisible()
  await expect(mainWindow.locator('.file-diff-grid-row')).toHaveCount(0)

  const largeDiffText = Array.from({ length: 3000 }, (_, index) => `export const row${index} = ${index}\n`).join('')
  await workspace.writeText('diff-target.tsx', largeDiffText)
  await expect(mainWindow.locator('[data-testid="file-diff-virtual-surface"]')).toBeVisible()
  await expect.poll(() => mainWindow.locator('.file-diff-virtual-row').count()).toBeLessThan(500)

  await workspace.writeText(
    'diff-target.tsx',
    'export function Example() {\n  const label = "again"\n  return <section className="updated">{label}</section>\n}\n',
  )
  await expect(mainWindow.locator('.file-diff-viewer')).toContainText('const label = "again"')
  await expect(mainWindow.locator('.file-diff-viewer .file-token--tag-name', { hasText: 'section' }).first()).toBeVisible()

  await fileExplorerItem(mainWindow, 'large-diff.txt').dblclick()
  await mainWindow.getByRole('tab', { name: 'Diff', exact: true }).click()
  await expect(mainWindow.getByRole('button', { name: 'Layout: Unified' })).toBeVisible()
  await expect(mainWindow.locator('.file-diff-viewer__viewport')).toHaveAttribute('data-row-count', /[1-9]\d{2,}/)
  await expect.poll(() => mainWindow.locator('.file-viewer-virtual-surface__row').count()).toBeLessThan(100)
})

// @covers file-viewer: View switcher follows file type
// @covers file-viewer: View modes
test('an untracked text file stays in Text with a reason on the disabled Diff tab', async ({ createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-untracked-diff',
    seed: { files: { 'tracked.ts': 'export const tracked = true;\n' } },
  })
  const git = (...args: string[]) => execFileAsync('git', args, { cwd: workspace.rootDir })
  await git('init')
  await git('config', 'user.email', 'e2e@example.com')
  await git('config', 'user.name', 'E2E')
  await git('add', '--', 'tracked.ts')
  await git('commit', '-m', 'initial')
  await workspace.writeText('new.ts', 'export const untracked = true;\n')

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)
  await fileExplorerItem(mainWindow, 'new.ts').dblclick()
  const diff = mainWindow.getByRole('tab', { name: 'Diff', exact: true })
  await expect(diff).toHaveAttribute('title', 'Nothing to compare: this file is not tracked by Git.')
  await expect(diff).toBeDisabled()
  await expect(mainWindow.getByRole('tab', { name: 'Text', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(mainWindow.locator('.file-text-viewer')).toBeVisible()

  await mainWindow.getByLabel('Close file tab').click()
  await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(0)
  await mainWindow.evaluate((path) => {
    window.dispatchEvent(new CustomEvent('terminay-open-file', { detail: { initialMode: 'diff', path } }))
  }, `${workspace.rootDir}/new.ts`)
  const panel = mainWindow.locator('.file-panel')
  await expect(panel.getByRole('status')).toHaveText('Nothing to compare: this file is not tracked by Git.')
  await expect(panel.getByRole('tab', { name: 'Text', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(panel.getByRole('tab', { name: 'Diff', exact: true })).toBeDisabled()
  await expect(panel.locator('.file-text-viewer')).toBeVisible()
  await expect(panel.locator('.file-hex-viewer')).toHaveCount(0)

  if (process.env.TERMINAY_E2E_REVIEW_IMAGES === '1') {
    await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', 'dark')
    await panel.screenshot({ path: test.info().outputPath('untracked-file-dark.png') })
    await mainWindow.getByRole('menubar').getByRole('menuitem', { name: 'Terminay', exact: true }).click()
    await mainWindow.getByRole('menu', { name: 'Terminay', exact: true })
      .getByRole('menuitem', { name: 'Settings', exact: true }).click()
    const settings = mainWindow.locator('[data-in-page-window="settings"]')
    await settings.getByRole('button', { name: 'This device', exact: true }).click()
    await settings.getByRole('button', { name: 'Appearance', exact: true }).click()
    await chooseOption(settings, 'Appearance', 'light')
    await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', 'light')
    await settings.getByRole('button', { name: 'Close', exact: true }).click()
    await panel.screenshot({ path: test.info().outputPath('untracked-file-light.png') })
  }
})

// @covers file-viewer: Server-generated diff contract
test('Diff isolates a bracketed filename', async ({ createWorkspace, mainWindow }) => {
  const target = '[id].ts'
  const workspace = await createWorkspace({
    name: 'file-viewer-literal-diff',
    seed: { files: { [target]: 'base\n', 'i.ts': 'base\n', 'd.ts': 'base\n' } },
  })
  const git = (...args: string[]) => execFileAsync('git', args, { cwd: workspace.rootDir })
  await git('init')
  await git('config', 'user.email', 'e2e@example.com')
  await git('config', 'user.name', 'E2E')
  await git('add', '--all')
  await git('commit', '-m', 'initial')
  await workspace.writeText('i.ts', 'changed i.ts\n')
  await workspace.writeText('d.ts', 'changed d.ts\n')

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)
  await fileExplorerItem(mainWindow, target).dblclick()
  await selectFileView(mainWindow, 'Diff')
  const diff = mainWindow.locator('.file-diff-viewer')
  await expect(diff.getByText('No changes. This file matches HEAD.')).toBeVisible()
  if (process.env.TERMINAY_E2E_REVIEW_IMAGES === '1') {
    await mainWindow.screenshot({ path: test.info().outputPath('literal-diff-unchanged.png') })
  }

  await workspace.writeText(target, 'changed [id].ts\n')
  await expect(diff).toContainText('changed [id].ts')
  await expect(diff).not.toContainText('changed i.ts')
  await expect(diff).not.toContainText('changed d.ts')
  if (process.env.TERMINAY_E2E_REVIEW_IMAGES === '1') {
    await mainWindow.screenshot({ path: test.info().outputPath('literal-diff-modified.png') })
  }
})

// @covers file-viewer: Diff rows fit the pane
test('a diff with long lines keeps every row the width of the pane and wraps', async ({ createWorkspace, mainWindow }) => {
  const longValue = Array.from({ length: 24 }, (_, index) => `--filter @scope/package-${index}`).join(' ')
  const before = `{\n  "name": "demo",\n  "type": "module",\n  "dev": "${longValue} run dev",\n  "end": true\n}\n`
  const after = before.replace('"module"', '"commonjs"').replace('run dev', 'run dev --watch')
  const workspace = await createWorkspace({
    name: 'file-viewer-long-diff',
    seed: { files: { 'package.json': before } },
  })
  await execFileAsync('git', ['init'], { cwd: workspace.rootDir })
  await execFileAsync('git', ['config', 'user.email', 'e2e@example.com'], { cwd: workspace.rootDir })
  await execFileAsync('git', ['config', 'user.name', 'E2E'], { cwd: workspace.rootDir })
  await execFileAsync('git', ['add', 'package.json'], { cwd: workspace.rootDir })
  await execFileAsync('git', ['commit', '-m', 'initial'], { cwd: workspace.rootDir })
  await workspace.writeText('package.json', after)

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)
  await fileExplorerItem(mainWindow, 'package.json').dblclick()
  await mainWindow.getByRole('tab', { name: 'Diff', exact: true }).click()
  await expect(mainWindow.locator('.file-diff-viewer')).toContainText('"commonjs"')

  const measureRows = () =>
    mainWindow.locator('.file-diff-viewer__viewport').evaluate((viewport) => {
      const wrappers = [...viewport.querySelectorAll<HTMLElement>('.file-diff-virtual-row')]
        .map((wrapper) => ({ box: wrapper.getBoundingClientRect(), inner: wrapper.firstElementChild as HTMLElement }))
        .sort((first, second) => first.box.top - second.box.top)
      const viewportBox = viewport.getBoundingClientRect()
      return {
        scrollsSideways: viewport.scrollWidth > viewport.clientWidth,
        clientWidth: viewport.clientWidth,
        rows: wrappers.map(({ box, inner }) => ({
          left: Math.round(box.left - viewportBox.left),
          width: Math.round(box.width),
          height: Math.round(box.height),
          drawnHeight: inner.offsetHeight,
          top: box.top,
          bottom: box.bottom,
          sideWidths: [...inner.querySelectorAll<HTMLElement>('.file-diff-side')].map((side) =>
            Math.round(side.getBoundingClientRect().width),
          ),
        })),
      }
    })

  const checkLayout = async (layout: string) => {
    await mainWindow.getByRole('button', { name: /^Layout: / }).click()
    await mainWindow.getByRole('menuitemradio', { name: layout, exact: true }).click()
    await expect(mainWindow.getByRole('button', { name: `Layout: ${layout}` })).toBeVisible()
    await expect.poll(async () => (await measureRows()).rows.some((row) => row.height > 30)).toBe(true)
    const { clientWidth, rows, scrollsSideways } = await measureRows()
    expect(scrollsSideways).toBe(false)
    for (const [index, row] of rows.entries()) {
      expect(row.left).toBe(0)
      expect(row.width).toBe(clientWidth)
      expect(row.drawnHeight).toBeLessThanOrEqual(row.height)
      if (row.sideWidths.length === 2) {
        expect(Math.abs(row.sideWidths[0] - row.sideWidths[1])).toBeLessThanOrEqual(1)
      }
      if (index > 0) expect(row.top).toBeGreaterThanOrEqual(rows[index - 1].bottom - 0.5)
    }
    await mainWindow.screenshot({ path: test.info().outputPath(`long-diff-${layout.replaceAll(' ', '-')}.png`) })
  }

  await checkLayout('Side by side')
  await checkLayout('Unified')
})

test('a project-root-relative Markdown preview link opens the file and does not navigate the app', async ({ createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-markdown-links',
    seed: {
      files: {
        'README.md': '# Read me\n\nSee the [guide](/docs/guide.md).\n',
        'docs/guide.md': '# Guide\n\nThe guide body.\n',
      },
    },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'README.md').dblclick()
  await leaveDocumentView(mainWindow)
  const preview = mainWindow.locator('.file-preview-markdown')
  await expect(preview).toContainText('See the guide')

  const urlBeforeNavigation = mainWindow.url()
  await preview.getByRole('link', { name: 'guide' }).click()

  // The linked document opens in its own tab, in the Documentation view.
  await expect(mainWindow.locator('.documentation-editor:visible')).toContainText('The guide body.')
  await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(2)
  // The click was intercepted: the app window did not navigate to the link.
  expect(mainWindow.url()).toBe(urlBeforeNavigation)
})

// @covers file-viewer: Text mode engines
test('text mode colorizes syntax on open without needing a scroll', async ({ createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'file-viewer-text-colorize',
    seed: {
      files: {
        'spec.md': '# Heading\n\nThis is **bold** text with a [link](https://example.com).\n\n- one\n- two\n',
      },
    },
  })

  await setProjectRoot(mainWindow, workspace.rootDir)
  await openFileExplorer(mainWindow)

  await fileExplorerItem(mainWindow, 'spec.md').dblclick()
  await leaveDocumentView(mainWindow)
  await mainWindow.getByRole('tab', { name: 'Text', exact: true }).click()

  // Monaco renders every token as a span.mtk<N>; plaintext is entirely mtk1.
  // If markdown tokenization painted, there must be visible non-mtk1 tokens
  // straight away — without the user scrolling to force a re-render.
  await expect(mainWindow.locator('.file-text-viewer .monaco-editor .view-line').first()).toBeVisible()
  await expect(mainWindow.locator('.file-text-viewer .monaco-editor .view-line span:not(.mtk1)').first()).toBeVisible()
})
