import { keepReviewImages } from './support/review-images';
import type { Locator, Page, TestInfo } from '@playwright/test'
import { expect, test } from './fixtures'

// Settings › AI › Microphone before, during and after microphone access (#1340).

type Held = {
  /** What asking for the microphone answers: granted, or the name of the refusal. */
  answer: 'granted' | 'NotAllowedError' | 'NotFoundError' | 'NotReadableError'
  labels: string[]
  asked: number
  /** While set, listing the devices waits. */
  waiting: boolean
}

/** Holds what the platform says about microphones, so each state can be shown. */
async function holdMicrophones(page: Page) {
  await page.evaluate(() => {
    const held: Held = { answer: 'NotAllowedError', labels: [''], asked: 0, waiting: false }
    ;(window as unknown as { __microphones: Held }).__microphones = held
    const devices = navigator.mediaDevices
    devices.getUserMedia = async () => {
      held.asked += 1
      if (held.answer !== 'granted') throw new DOMException('Refused', held.answer)
      return new MediaStream()
    }
    devices.enumerateDevices = async () => {
      while (held.waiting) await new Promise((resolve) => setTimeout(resolve, 20))
      return held.labels.map(
        (label) => ({ deviceId: label && `id-${label}`, groupId: label, kind: 'audioinput', label, toJSON: () => ({}) }) as MediaDeviceInfo,
      )
    }
  })
}

const hold = (page: Page, next: Partial<Held>) =>
  page.evaluate((values) => {
    Object.assign((window as unknown as { __microphones: Held }).__microphones, values)
  }, next)

const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __microphones: Held }).__microphones.asked)

const colorOf = (part: Locator) => part.evaluate((node) => getComputedStyle(node).color)

/** The colour a token has where `part` is drawn. */
const tokenAt = (part: Locator, token: string) =>
  part.evaluate((node, name) => {
    const probe = document.createElement('i')
    probe.style.color = `var(${name})`
    node.append(probe)
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  }, token)

const borderOf = (part: Locator) => part.evaluate((node) => getComputedStyle(node).borderTopColor)

async function shoot(page: Page, name: string, testInfo: TestInfo) {
  if (!keepReviewImages(testInfo)) return
  const path = testInfo.outputPath(`${name}.png`)
  await page.screenshot({ path, animations: 'disabled' })
  await testInfo.attach(name, { path, contentType: 'image/png' })
}

// @covers dictation: The Microphone setting says why it is off and offers access
test('the Microphone setting without access gives its reason and fix, not an error', async ({ appHarness }, testInfo) => {
  const settings = await appHarness.openSettingsAt('device', 'ai')
  const microphone = settings.getByRole('combobox', { name: 'Microphone', exact: true })
  const field = settings.locator('.tds-choice-field').filter({ has: microphone })
  const allow = settings.getByRole('button', { name: 'Allow access', exact: true })
  await expect(allow).toBeEnabled()
  await expect(microphone).toHaveAttribute('aria-disabled', 'true')

  for (const scheme of ['light', 'dark'] as const) {
    await settings.emulateMedia({ colorScheme: scheme })
    for (const width of [1280, 390]) {
      await settings.setViewportSize({ width, height: 820 })
      await allow.scrollIntoViewIfNeeded()
      await shoot(settings, `microphone-no-access-${scheme}-${width}`, testInfo)
      const at = `${scheme} at ${width}px`
      const reason = settings.getByText(/^Microphone access has not been granted yet\./u)
      const [error, dimmed] = [await tokenAt(field, '--tds-error-text'), await tokenAt(field, '--tds-disabled')]
      const failed = await tokenAt(field, '--tds-failed')

      expect.soft(await colorOf(field.locator('.tds-choice-label')), `the label is dimmed, ${at}`).toBe(dimmed)
      expect.soft(await colorOf(reason), `the reason is not red, ${at}`).not.toBe(error)
      expect.soft(await colorOf(reason), `the reason is not dimmed, ${at}`).not.toBe(dimmed)
      expect.soft(await borderOf(microphone), `the disabled choice has no error border, ${at}`).not.toBe(failed)
      await expect.soft(microphone, `the choice is not invalid, ${at}`).not.toHaveAttribute('aria-invalid', 'true')
      await expect.soft(settings.getByRole('alert').filter({ hasText: 'Microphone' }), `nothing is announced as an error, ${at}`).toHaveCount(0)
      await expect.soft(reason, `the reason says how to fix it, ${at}`).toContainText('Allow access to choose a microphone.')
      await expect.soft(field.getByRole('button', { name: 'Allow access', exact: true }), `the fix sits with the reason, ${at}`).toHaveCount(1)
      await expect.soft(settings.getByRole('button', { name: 'Refresh', exact: true }), `nothing else is offered, ${at}`).toHaveCount(0)
      await expect.soft(microphone, `the reason describes the choice, ${at}`).toHaveAccessibleDescription(/^Microphone access has not been granted yet\./u)
    }
  }
})

// @covers dictation: The Microphone setting says why it is off and offers access
test('allowing microphone access from its reason turns the setting on', async ({ appHarness }, testInfo) => {
  const settings = await appHarness.openSettingsAt('device', 'ai')
  await settings.setViewportSize({ width: 1280, height: 820 })
  await holdMicrophones(settings)
  const microphone = settings.getByRole('combobox', { name: 'Microphone', exact: true })
  const field = settings.locator('.tds-choice-field').filter({ has: microphone })
  const allow = field.getByRole('button', { name: 'Allow access', exact: true })

  const offWith = async (words: string) => {
    await expect(field).toContainText(words)
    await expect(microphone).toHaveAttribute('aria-disabled', 'true')
    await expect(microphone).not.toHaveAttribute('aria-invalid', 'true')
    await expect(allow).toBeVisible()
  }

  await expect(allow).toBeEnabled()

  // Blocked, with a microphone the browser lists but will not name.
  await allow.click()
  await offWith('Microphone access is blocked here.')
  await shoot(settings, 'microphone-blocked-1280', testInfo)
  // A second press while it works does not ask again.
  await hold(settings, { answer: 'NotFoundError', labels: [], waiting: true })
  await allow.click()
  await expect(allow).toHaveAttribute('aria-busy', 'true')
  await allow.press('Enter')
  expect(await asked(settings)).toBe(2)
  await hold(settings, { waiting: false })
  await offWith('No microphone was found.')
  await expect(field).not.toContainText('blocked')
  await hold(settings, { answer: 'NotReadableError' })
  await allow.click()
  await offWith('Close other apps that use it')

  await hold(settings, { answer: 'granted', labels: ['Desk microphone'] })
  await allow.click()
  await expect(microphone).not.toHaveAttribute('aria-disabled', 'true')
  await expect(allow).toHaveCount(0)
  await expect(field).toContainText('Audio input device used for dictation recording.')
  const refresh = field.getByRole('button', { name: 'Refresh', exact: true })
  await shoot(settings, 'microphone-allowed-1280', testInfo)

  // Looking again leaves the choice usable.
  await hold(settings, { waiting: true })
  await refresh.click()
  await expect(refresh).toHaveAttribute('aria-busy', 'true')
  await expect(microphone).not.toHaveAttribute('aria-disabled', 'true')
  await hold(settings, { waiting: false, labels: [] })
  await expect(field).toContainText('No microphone was found. Connect one, then press Refresh.')
  await expect(microphone).not.toHaveAttribute('aria-disabled', 'true')

  // A chosen microphone that goes is an error on a choice that can be used.
  await hold(settings, { labels: ['Desk microphone'] })
  await refresh.click()
  await microphone.click()
  await settings.getByRole('option', { name: 'Desk microphone', exact: true }).click()
  await expect(microphone).toContainText('Desk microphone')
  await hold(settings, { labels: ['Other microphone'] })
  await refresh.click()
  await expect(field.getByRole('alert')).toContainText('The selected microphone is no longer available.')
  await expect(microphone).toHaveAttribute('aria-invalid', 'true')
  await expect(microphone).not.toHaveAttribute('aria-disabled', 'true')
  await expect(refresh).toBeVisible()

  // Access taken away: the browser lists microphones but names none.
  await hold(settings, { labels: [''], waiting: true })
  await refresh.click()
  await microphone.click()
  await expect(settings.getByRole('listbox')).toBeVisible()
  await hold(settings, { waiting: false })
  await expect(settings.getByRole('listbox')).toHaveCount(0)
  await offWith('Microphone access has not been granted yet.')
  await expect(microphone).toContainText('Saved microphone')
  expect(await asked(settings)).toBe(4)
})

// @covers dictation: The Microphone setting says why it is off and offers access
test('a page that cannot reach microphones does not offer to allow them', async ({ appHarness }) => {
  const settings = await appHarness.openSettingsAt('device', 'ai')
  const microphone = settings.getByRole('combobox', { name: 'Microphone', exact: true })
  const allow = settings.getByRole('button', { name: 'Allow access', exact: true })
  await expect(allow).toBeEnabled()
  await settings.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined }))
  await allow.click()
  await expect(microphone).toHaveAccessibleDescription(/^This page cannot reach microphones\./u)
  await expect(microphone).toHaveAttribute('aria-disabled', 'true')
  await expect(allow).toHaveCount(0)
})
