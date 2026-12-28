import type { Page } from '@playwright/test'
import { BROWSER_WORKSPACE, expect, test } from './support/browser-workspace'
import { keepReviewImages, reviewImage } from './support/review-images'
import { chooseOption } from './support/settings'
import { contextMenuItem } from './support/ui'

// @covers recording: Shared terminal tab recording state
// @covers recording: Accessible recording indicator
test('recording controls follow the same terminal across two browser views', { tag: BROWSER_WORKSPACE }, async ({ browser, browserWorkspace, mainWindow }, testInfo) => {
  await mainWindow.setViewportSize({ width: 960, height: 720 })
  const tab = (page: Page) => page.locator('.project-workspace--active .terminal-tab-content').first()
  const indicator = (page: Page) => tab(page).getByRole('img', { name: 'Recording terminal session' })
  const openMenu = (page: Page) => tab(page).click({ button: 'right' })
  await openMenu(mainWindow)
  await contextMenuItem(mainWindow, 'Start recording').click()
  await expect(indicator(mainWindow)).toBeVisible()

  const otherContext = await browser.newContext({ viewport: { width: 960, height: 720 }, colorScheme: 'dark' })
  try {
    const other = await otherContext.newPage()
    await other.addInitScript({ content: browserWorkspace.initScript })
    await other.goto(`${browserWorkspace.origin}/server.html`)
    await expect(indicator(other)).toBeVisible({ timeout: 15_000 })
    await openMenu(other)
    await expect(contextMenuItem(other, 'Stop recording')).toBeVisible()
    await expect(other.locator('html')).toHaveAttribute('data-tds-theme', 'dark')
    await reviewImage(other, testInfo, 'recording-in-second-view-dark')

    if (keepReviewImages(testInfo)) {
      const settings = await otherContext.newPage()
      await settings.addInitScript({ content: browserWorkspace.initScript })
      await settings.goto(`${browserWorkspace.origin}/server.html?auxiliary=settings&section=appearance-mode`)
      await chooseOption(settings, 'Appearance', 'Light')
      await expect(settings.locator('.settings-status')).toHaveText('Saved')
      await settings.close()
    }
    await other.reload()
    await expect(indicator(other)).toBeVisible({ timeout: 15_000 })
    if (keepReviewImages(testInfo))
      await expect(other.locator('html')).toHaveAttribute('data-tds-theme', 'light')
    await openMenu(other)
    await expect(contextMenuItem(other, 'Stop recording')).toBeVisible()
    await reviewImage(other, testInfo, 'recording-after-reload-light')

    await contextMenuItem(other, 'Stop recording').click()
    await expect(indicator(other)).toHaveCount(0)
    await expect(indicator(mainWindow)).toHaveCount(0)
    await openMenu(mainWindow)
    await expect(contextMenuItem(mainWindow, 'Start recording')).toBeVisible()
    await expect(contextMenuItem(mainWindow, 'Reveal last recording')).toBeVisible()
    await reviewImage(mainWindow, testInfo, 'recording-stopped-from-second-view')

    // Both views are attached when capture starts again.
    await contextMenuItem(mainWindow, 'Start recording').click()
    await expect(indicator(other)).toBeVisible()
    await openMenu(other)
    await contextMenuItem(other, 'Stop recording').click()
    await expect(indicator(mainWindow)).toHaveCount(0)
  } finally {
    await otherContext.close()
  }
})
