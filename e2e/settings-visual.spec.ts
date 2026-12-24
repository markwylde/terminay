import { keepReviewImages } from './support/review-images';
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { setDeviceAppearance, visitSettingsCategory } from './support/settings'

// Screenshots for the Settings visual pass. They assert the shared layout
// lines (one header band height across columns) and attach images for review.

async function shoot(page: Page, name: string, testInfo: import('@playwright/test').TestInfo) {
  if (!keepReviewImages(testInfo)) return
  await page.waitForTimeout(250)
  const path = testInfo.outputPath(`${name}.png`)
  await page.screenshot({ path })
  await testInfo.attach(name, { path, contentType: 'image/png' })
}

for (const scheme of ['dark', 'light'] as const) {
  test(`Settings categories in ${scheme} mode`, async ({ appHarness, mainWindow }, testInfo) => {
    await setDeviceAppearance(mainWindow, scheme)
    const settings = await appHarness.openSettingsAt('device', 'appearance')
    await settings.emulateMedia({ colorScheme: scheme })
    // Each place's pages: this device's, then the Local server's.
    for (const [place, sectionId, label] of [
      ['device', 'appearance', 'device-appearance'],
      ['device', 'updates', 'device-updates'],
      ['device', 'servers', 'device-servers'],
      ['Local', 'interaction', 'server-interaction'],
      ['Local', 'updates', 'server-updates'],
      ['Local', 'remote', 'server-remote-access'],
      ['Local', 'macros', 'server-macros'],
      ['Local', 'extensions', 'server-extensions'],
    ] as const) {
      await visitSettingsCategory(settings, place, sectionId)
      await expect(settings.locator('.settings-shell')).toBeVisible()
      // The page's header rows share one line. A collection draws no header
      // band of its own: its actions are in the page header.
      await expect(settings.locator('.settings-column-header')).toHaveCount(0)
      for (const band of ['.settings-shell .tds-hd']) {
        const boxes = await settings.locator(band).evaluateAll((nodes) =>
          nodes
            .filter((node) => (node as HTMLElement).offsetParent !== null)
            .map((node) => node.getBoundingClientRect())
            .map((rect) => ({ top: Math.round(rect.top), height: Math.round(rect.height) })),
        )
        expect(new Set(boxes.map((box) => box.top)).size).toBe(1)
        expect(new Set(boxes.map((box) => box.height)).size).toBe(1)
      }
      await shoot(settings, `${scheme}-${label}-1280`, testInfo)
      if (sectionId === 'servers' || sectionId === 'macros' || sectionId === 'extensions') {
        await settings.setViewportSize({ width: 760, height: 820 })
        // A collection opens one level at a time at every width.
        await expect(settings.locator('.settings-shell')).toHaveAttribute('data-settings-layout', 'page')
        await shoot(settings, `${scheme}-${label}-narrow`, testInfo)
      }
    }
    await settings.close()
  })
}

/** What draws a control's box: its ground and the line around it. */
const boxOf = (control: Locator) =>
  control.evaluate((node) => {
    const style = getComputedStyle(node)
    return {
      ground: style.backgroundColor,
      lines: (['Top', 'Right', 'Bottom', 'Left'] as const).map(
        (side) => `${style[`border${side}Width`]} ${style[`border${side}Style`]} ${style[`border${side}Color`]}`,
      ),
      radius: style.borderTopLeftRadius,
    }
  })

// @covers design-system: A field in a card is the same box as a choice
test('text and number fields in Settings are the same white box as choices', async ({ appHarness, mainWindow }, testInfo) => {
  // System, so each window's emulated light setting gives the light palette.
  await setDeviceAppearance(mainWindow, 'system')
  const appearance = await appHarness.openSettingsAt('device', 'appearance')
  await appearance.emulateMedia({ colorScheme: 'light' })
  await appearance.setViewportSize({ width: 1280, height: 820 })
  const choice = appearance.getByRole('combobox', { name: 'Changes view' })
  const height = appearance.locator('.tds-card .tds-ranged .tds-input').first()
  await height.scrollIntoViewIfNeeded()
  await shoot(appearance, 'light-fields-appearance-1280', testInfo)
  const choiceBox = await boxOf(choice)
  expect(choiceBox.ground).toBe('rgb(255, 255, 255)')
  expect.soft(await boxOf(height), 'a number field at 1280px').toEqual(choiceBox)
  // On a phone a choice is a row, so the field is held to the box a choice has when wide.
  await appearance.setViewportSize({ width: 390, height: 820 })
  await height.scrollIntoViewIfNeeded()
  await shoot(appearance, 'light-fields-appearance-390', testInfo)
  expect.soft(await boxOf(height), 'a number field at 390px').toEqual(choiceBox)
  await appearance.close()

  const remote = await appHarness.openSettingsAt('Local', 'remote-access-host')
  await remote.emulateMedia({ colorScheme: 'light' })
  for (const width of [1280, 390]) {
    await remote.setViewportSize({ width, height: 820 })
    const server = remote.getByLabel('App server', { exact: true })
    await server.scrollIntoViewIfNeeded()
    await shoot(remote, `light-fields-remote-access-${width}`, testInfo)
    expect.soft(await boxOf(server), `a text field at ${width}px`).toEqual(choiceBox)
  }
  await remote.close()

  // With the Dark appearance on a light system the workspace is dark, and its fields keep their own ground.
  await setDeviceAppearance(mainWindow, 'dark')
  await mainWindow.emulateMedia({ colorScheme: 'light' })
  await mainWindow.getByRole('button', { name: 'Home', exact: true }).click()
  await mainWindow.locator('[data-terminay-home-section-tab="automations"]').click()
  await mainWindow.locator('[data-terminay-automation-new]:visible').first().click()
  const name = mainWindow.locator('[data-terminay-automation-field="name"]:visible')
  await expect(name).toBeVisible()
  await shoot(mainWindow, 'light-system-new-automation', testInfo)
  const trigger = mainWindow.locator('[data-terminay-automation-field="trigger-kind"]:visible')
  expect(await boxOf(name)).toEqual({ ...(await boxOf(trigger)), ground: 'rgb(26, 28, 32)' })
})
