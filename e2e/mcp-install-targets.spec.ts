import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

const TARGETS = ['claude-code', 'codex', 'cursor', 'antigravity', 'grok', 'opencode']

async function openMcpInstallModal(appHarness: { openMacroLauncher(page: Page): Promise<void> }, page: Page) {
  await appHarness.openMacroLauncher(page)
  await page.getByLabel('Search commands').fill('install terminay mcp')
  const item = page.locator('.macro-launcher-item').filter({
    has: page.locator('.macro-launcher-item-title', { hasText: 'Install Terminay MCP' }),
  })
  await expect(item).toBeVisible()
  await item.click()
  const dialog = page.getByRole('dialog', { name: 'Install Terminay MCP' })
  await expect(dialog).toBeVisible()
  return dialog
}

// @covers mcp-server: Registration management surface
test('lists the built-in agents extension install targets and explains when it is disabled', async ({ appHarness, mainWindow }, testInfo) => {
  let dialog = await openMcpInstallModal(appHarness, mainWindow)
  const rows = dialog.locator('[data-mcp-install-target]')
  await expect(rows).toHaveCount(TARGETS.length, { timeout: 60_000 })
  expect(await rows.evaluateAll((elements) => elements.map((element) => element.getAttribute('data-mcp-install-target')))).toEqual(
    TARGETS.map((target) => `com.terminay.builtin-agents/${target}`),
  )
  await expect(dialog.getByText('Antigravity CLI', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Gemini CLI')).toHaveCount(0)
  await dialog.screenshot({ path: testInfo.outputPath('screenshots', 'mcp-install-modal.png') })
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  const settingsWindow = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'extensions' })
  await settingsWindow.locator('.settings-list-item', { hasText: 'Built-in Agents' }).click()
  const agentsCard = settingsWindow.getByRole('article').filter({ hasText: 'terminay-builtin-agents' })
  const enabled = agentsCard.getByRole('switch', { name: 'Enabled', exact: true })
  await expect(enabled).toBeChecked()
  await enabled.click()
  await expect(enabled).not.toBeChecked({ timeout: 60_000 })

  dialog = await openMcpInstallModal(appHarness, mainWindow)
  await expect(dialog.getByRole('note')).toContainText('Built-in Agents extension', { timeout: 60_000 })
  await expect(dialog.locator('[data-mcp-install-target]')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /^(Install|Uninstall)$/u })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()

  await enabled.click()
  await expect(enabled).toBeChecked({ timeout: 60_000 })
})
