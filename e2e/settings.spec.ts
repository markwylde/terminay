import { gzipSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { builtInExtensionStates, isUnsettledExtensionState } from '../scripts/support/built-in-extension-states.mjs'
import { defaultTerminalSettings, normalizeTerminalSettings } from '../src/terminalSettings'
import { expect, test } from './fixtures'
import {
  chooseOption,
  resetSettingsToDefaults,
  settingsBack,
  settingsCategoriesIn,
  settingsCategory,
  settingsCategoryCount,
  settingsCategoryGroups,
  settingsChoice,
  settingsField,
  settingsHeaderAction,
  settingsSearch,
  setDeviceAppearance,
  settingsSidebar,
  settingsSwitch,
} from './support/settings'
import { keepReviewImages } from './support/review-images'
import { typeInVisibleTerminal } from './support/terminal-input'

function customExtensionRows(page: Page) {
  return page.locator('#section-file-viewer-refresh .settings-custom-extensions__item')
}

async function writeToActiveTerminal(page: Page, data: string): Promise<void> {
  await typeInVisibleTerminal(page, data)
}

const navItem = settingsCategory

function listItem(page: Page, label: string) {
  return page.locator('.settings-list-column .settings-list-item').filter({ has: page.locator('.settings-list-item-label', { hasText: label }) })
}

// @covers extension-platform: Extensions as a Settings section
// @covers extension-platform: Extensions section content
// @covers extension-platform: Install from an uploaded package file
// @covers extension-platform: Uploaded package labelling
// @covers settings-shortcuts-and-desktop-integration: Settings and Extensions surfaces select a server
// @covers extension-platform: An install review states what the package asks for
test('shows selected-server extensions and installs an uploaded extension', async ({ appHarness, mainWindow }, testInfo) => {
  const settingsWindow = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'extensions' })

  // Extensions are the server's: Settings opens on the Local server.
  await expect(settingsSidebar(settingsWindow).getByRole('heading', { name: 'Local', level: 2 })).toBeVisible()
  await expect(navItem(settingsWindow, 'Extensions')).toHaveAttribute('aria-current', 'true')
  // Extensions is a collection: it opens on its list, and Install extension…
  // in the page header opens the install page in its place.
  await expect(settingsHeaderAction(settingsWindow, 'Install extension…')).toBeVisible()
  await expect(settingsWindow.locator('[data-settings-more]')).toHaveCount(0)
  await expect(settingsWindow.locator('.settings-list-section-title')).toContainText(['Built-in'])
  await expect(listItem(settingsWindow, 'Built-in Agents')).toContainText('On')
  // The Windows installer probe reads the built-in states with this same
  // reader after a merge; it must find them here first.
  await expect
    .poll(async () => {
      const states = await builtInExtensionStates(settingsWindow)
      return states !== undefined && states.length > 0 && !states.some(isUnsettledExtensionState) && states.includes('On')
    })
    .toBe(true)
  await expect(settingsCategoryCount(settingsWindow, 'Extensions')).toHaveText(/\d+/u)
  await settingsHeaderAction(settingsWindow, 'Install extension…').click()
  await expect(settingsWindow.locator('.settings-detail-title')).toHaveText('Install extension')
  await expect(settingsWindow.getByText('Third-party extensions are trusted code')).toBeVisible()
  await settingsBack(settingsWindow).click()

  await listItem(settingsWindow, 'Built-in Agents').click()
  await expect(settingsWindow.locator('.settings-detail-title')).toHaveText('Built-in Agents')
  const agentsCard = settingsWindow.getByRole('article').filter({ hasText: 'terminay-builtin-agents' })
  await expect(agentsCard).toBeVisible()
  await expect(settingsWindow.getByRole('article')).toHaveCount(1)
  // Each harness is a switch in the card named Agents.
  const agents = agentsCard.getByRole('form', { name: 'Agents', exact: true })
  const harnessSwitches = agents.locator('[data-harness-switch]').getByRole('switch')
  await expect(harnessSwitches).toHaveCount(6)
  for (const harness of ['Claude Code', 'Codex', 'Grok', 'oh-my-pi', 'Antigravity', 'OpenCode']) {
    await expect(settingsSwitch(agents, harness)).toBeChecked()
  }
  // A harness switch is a persisted server setting: it survives reopening Settings.
  // A switch shows its new state once the server has committed it.
  await settingsSwitch(agentsCard, 'Grok').click()
  await expect(settingsSwitch(agentsCard, 'Grok')).not.toBeChecked()
  await settingsWindow.close()
  const reopenedSettings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'extensions' })
  await listItem(reopenedSettings, 'Built-in Agents').click()
  const reopenedAgentsCard = reopenedSettings.getByRole('article').filter({ hasText: 'terminay-builtin-agents' })
  await expect(settingsSwitch(reopenedAgentsCard, 'Grok')).not.toBeChecked()
  await expect(settingsSwitch(reopenedAgentsCard, 'Codex')).toBeChecked()
  await settingsSwitch(reopenedAgentsCard, 'Grok').click()
  await expect(settingsSwitch(reopenedAgentsCard, 'Grok')).toBeChecked()

  await settingsBack(reopenedSettings).click()
  await settingsHeaderAction(reopenedSettings, 'Install extension…').click()
  const packageJson = JSON.stringify({ name: 'terminay-e2e-uploaded-extension', version: '1.0.0', type: 'module', exports: { '.': './dist/extension.js' }, terminay: { manifestVersion: 1, id: 'dev.terminay.e2e-uploaded', displayName: 'E2E uploaded agent', api: '^3.0.0', engines: { terminay: '>=1', node: '>=22' }, entrypoint: 'dist/extension.js', permissions: ['agent-observation'], contributes: { agentSessionSources: [{ id: 'dev.terminay.e2e-uploaded/sessions', displayName: 'E2E uploaded', harnesses: [{ id: 'e2e-uploaded', displayName: 'E2E uploaded' }] }] } } })
  const archive = npmPackArchive({ 'package/package.json': packageJson, 'package/dist/extension.js': 'export async function activate() {}\n' })
  await reopenedSettings.locator('input[type="file"][accept*=".tgz"]').setInputFiles({ name: 'terminay-e2e-uploaded-extension-1.0.0.tgz', mimeType: 'application/gzip', buffer: archive })
  await expect(reopenedSettings.getByRole('heading', { name: /Review terminay-e2e-uploaded-extension@1\.0\.0/u })).toBeVisible()
  await expect(reopenedSettings.getByText(/Uploaded package.*Unverified/u)).toBeVisible()
  await expect.soft(reopenedSettings.getByText('Review this exact package before running it on this server.', { exact: true })).toBeVisible()
  await expect.soft(reopenedSettings.getByRole('button', { name: /Install on/u })).toHaveText('Install on this server')
  // The review states what the package asks for, and never an audit that did
  // not run.
  const review = reopenedSettings.getByRole('form', { name: 'Extension installation preview' })
  if (keepReviewImages(testInfo)) {
    // System, so the emulated colour scheme picks the palette.
    await setDeviceAppearance(reopenedSettings, 'system')
    const size = reopenedSettings.viewportSize()
    await reopenedSettings.setViewportSize({ width: 1180, height: 1500 })
    for (const scheme of ['light', 'dark'] as const) {
      await reopenedSettings.emulateMedia({ colorScheme: scheme })
      await review.scrollIntoViewIfNeeded()
      await reopenedSettings.waitForTimeout(250)
      const path = testInfo.outputPath(`install-review-${scheme}.png`)
      await review.screenshot({ path })
      await testInfo.attach(`install-review-${scheme}`, { path, contentType: 'image/png' })
    }
    await reopenedSettings.emulateMedia({ colorScheme: null })
    if (size) await reopenedSettings.setViewportSize(size)
  }
  await expect.soft(review).toContainText('agent-observation')
  await expect.soft(review).toContainText('None declared')
  await expect.soft(review).toContainText('This is third-party trusted code.')
  await expect.soft(review).toContainText('Not checked')
  await expect.soft(review).not.toContainText('0 critical')
  // The progress message comes and goes, so keep every one that is shown.
  await reopenedSettings.evaluate(() => {
    const seen = new Set<string>()
    const look = () => {
      for (const status of document.querySelectorAll('[role="status"]')) {
        const text = status.textContent ?? ''
        if (text.startsWith('Working on')) seen.add(text)
      }
      document.documentElement.dataset.e2eWorkingOn = [...seen].join('|')
    }
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true })
  })
  await reopenedSettings.getByRole('button', { name: /Install on/u }).click()
  await expect(reopenedSettings.getByRole('status').filter({ hasText: /was installed/u })).toBeVisible({ timeout: 30_000 })
  await expect.soft(reopenedSettings.getByRole('status').filter({ hasText: /was installed/u })).toContainText('was installed on this server.')
  expect.soft(await reopenedSettings.evaluate(() => document.documentElement.dataset.e2eWorkingOn)).toBe('Working on this server…')
  await expect(reopenedSettings.getByRole('heading', { name: /Review terminay-e2e-uploaded-extension/u })).toHaveCount(0)
  // A custom install is listed under Custom and opens to its own card.
  await settingsBack(reopenedSettings).click()
  const uploaded = listItem(reopenedSettings, 'E2E uploaded agent')
  await expect(uploaded).toBeVisible({ timeout: 30_000 })
  await uploaded.click()
  await expect(reopenedSettings.getByRole('article').filter({ hasText: 'terminay-e2e-uploaded-extension' })).toContainText('1.0.0')
})

// @covers extension-platform: Extensions wording names the server in a sentence
// @covers settings-shortcuts-and-desktop-integration: Every Settings category has its own icon
test('Extensions has its own sidebar icon and says "this server" in its sentences', async ({ appHarness, mainWindow }, testInfo) => {
  const settings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'extensions' })
  await settingsHeaderAction(settings, 'Install extension…').click()
  await expect(settings.getByText('Third-party extensions are trusted code')).toBeVisible()
  // The server has told its label once the list has been read.
  await expect(settingsCategoryCount(settings, 'Extensions')).toHaveText(/\d+/u)
  for (const [scheme, width, height] of [['dark', 1280, 873], ['light', 1280, 873], ['light', 390, 780]] as const) {
    await settings.emulateMedia({ colorScheme: scheme })
    await settings.setViewportSize({ width, height })
    await expect(settings.locator('.settings-shell')).toHaveAttribute('data-settings-layout', width < 600 ? 'narrow' : /^(?!narrow$)/u)
    const path = testInfo.outputPath(`install-${scheme}-${width}.png`)
    await settings.screenshot({ path })
    await testInfo.attach(`install-${scheme}-${width}`, { path, contentType: 'image/png' })
  }
  // On a phone the categories are a page of their own.
  await settingsBack(settings).click()
  await settingsBack(settings).click()
  await expect(settingsCategory(settings, 'Extensions')).toBeVisible()
  await settingsCategory(settings, 'Extensions').scrollIntoViewIfNeeded()
  const list = testInfo.outputPath('categories-light-390.png')
  await settings.screenshot({ path: list })
  await testInfo.attach('categories-light-390', { path: list, contentType: 'image/png' })
  await settingsCategory(settings, 'Extensions').click()
  await settingsHeaderAction(settings, 'Install extension…').click()
  await settings.setViewportSize({ width: 1280, height: 873 })

  const icons = await settingsSidebar(settings).locator('[data-settings-category]').evaluateAll((categories) =>
    categories.map((category) => ({
      name: category.textContent ?? '',
      drawing: category.closest('.tds-row')?.querySelector('.tds-slot svg')?.innerHTML ?? '',
    })),
  )
  expect(icons.map((icon) => icon.name)).toContain('Extensions')
  // An icon that is nothing but a circle reads as a missing one.
  expect.soft(icons.filter((icon) => /^(<circle[^>]*>(<\/circle>)?)?$/u.test(icon.drawing)).map((icon) => icon.name)).toEqual([])
  expect.soft(new Set(icons.map((icon) => icon.drawing)).size).toBe(icons.length)

  await expect.soft(settings.getByText('They run on this server and can access files and networks available to that server account.', { exact: true })).toBeVisible()
  await expect.soft(settings.getByText('Upload a .tgz package (maximum 12 MiB) to this server.', { exact: true })).toBeVisible()
})

test('Group order: each place groups its own categories, with counts for collections', async ({ appHarness }) => {
  const settings = await appHarness.openSettingsAt('Local', 'macros')
  const groups = settingsCategoryGroups(settings)
  await expect(groups).toHaveText(['General', 'Terminal', 'Connections', 'Automation', 'Extensions', 'System'])
  await expect.poll(() => settingsCategoriesIn(settings, 'Connections')).toEqual(['Remote access'])
  await expect.poll(() => settingsCategoriesIn(settings, 'Automation')).toEqual(['Macros', 'Workflows', 'Recording', 'Bots'])
  await expect(settingsCategoryCount(settings, 'Macros')).toHaveText(/^3/u)
  await expect.poll(() => settingsCategoriesIn(settings, 'System')).toEqual(['Updates', 'Diagnostics'])

  await settings.locator('[data-settings-place="device"]').click()
  await expect(groups).toHaveText(['General', 'Terminal', 'Connections', 'System'])
  await expect.poll(() => settingsCategoriesIn(settings, 'Connections')).toEqual(['Servers', 'Sync', 'Import & export'])
  await expect.poll(() => settingsCategoriesIn(settings, 'System')).toEqual(['Updates'])
})

test('Opening Settings at a macro selects it', async ({ appHarness, mainWindow }) => {
  const settings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'macros', itemId: 'say-hello' })
  await expect(navItem(settings, 'Macros')).toHaveAttribute('aria-current', 'true')
  await expect(settings.locator('.settings-detail-title')).toHaveText('Say hello to person')
  await expect(settings.getByLabel('Macro name')).toHaveValue('Say hello to person')
})

// @covers settings-shortcuts-and-desktop-integration: Settings collections open one level at a time
test('Narrow window and widening again: one level at a time, the open item kept', async ({ appHarness, mainWindow }) => {
  const settings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'macros' })
  const shell = settings.locator('.settings-shell')
  const sidebar = settingsSidebar(settings)
  await settings.setViewportSize({ width: 1280, height: 820 })
  await expect(shell).toHaveAttribute('data-settings-layout', 'page')
  await expect(shell).toHaveAttribute('data-settings-stage', 'list')
  await settings.locator('.settings-list-column').getByRole('button', { name: /Create a pull request/u }).click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'detail')
  await expect(settings.locator('.settings-detail-title')).toHaveText('Create a pull request')
  await expect(settings.locator('.settings-list-column')).toHaveCount(0)

  // Narrower, the categories stay beside the open macro.
  await settings.setViewportSize({ width: 760, height: 820 })
  await expect(shell).toHaveAttribute('data-settings-stage', 'detail')
  await expect(sidebar).toBeVisible()
  await expect(settings.locator('.settings-detail-title')).toHaveText('Create a pull request')

  // Too narrow for the categories beside a page: one column at a time.
  await settings.setViewportSize({ width: 560, height: 820 })
  await expect(shell).toHaveAttribute('data-settings-layout', 'narrow')
  await expect(shell).toHaveAttribute('data-settings-stage', 'detail')
  await expect(sidebar).toBeHidden()
  await expect(settings.locator('.settings-detail-title')).toHaveText('Create a pull request')
  const back = settingsBack(settings)
  await expect(back).toHaveText(/Macros/u)
  await back.click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'list')
  await expect(settings.locator('.settings-right-pane')).toHaveCount(0)
  // It goes back to the place's categories, named for the place.
  await expect(back).toHaveText(/Local/u)
  await back.click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'sidebar')
  await expect(sidebar).toBeVisible()
  await navItem(settings, 'Macros').click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'list')
  await settings.locator('.settings-list-column').getByRole('button', { name: /Update OS/u }).click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'detail')
  await expect(settings.locator('.settings-detail-title')).toHaveText('Update OS')

  // Wide again: still the open macro, with its back link, and the list marks it on return.
  await settings.setViewportSize({ width: 1280, height: 820 })
  await expect(shell).toHaveAttribute('data-settings-layout', 'page')
  await expect(settings.locator('.settings-detail-title')).toHaveText('Update OS')
  await expect(settingsBack(settings)).toHaveText(/Macros/u)
  await settingsBack(settings).click()
  await expect(settings.locator('.settings-list-column').getByRole('button', { name: /Update OS/u })).toHaveAttribute('aria-current', 'true')
})

// @covers settings-shortcuts-and-desktop-integration: Settings is a sidebar page
test('A phone opens Settings on its categories, searches there, and opens a collection from them', async ({ appHarness, mainWindow }, testInfo) => {
  const settings = await appHarness.openSettingsWindow({ page: mainWindow })
  const shell = settings.locator('.settings-shell')
  const sidebar = settingsSidebar(settings)
  await settings.setViewportSize({ width: 390, height: 820 })
  // Opened without naming a category, a phone shows the categories alone.
  await settings.reload()
  await expect(shell).toHaveAttribute('data-settings-layout', 'narrow')
  await expect(shell).toHaveAttribute('data-settings-stage', 'sidebar')
  await expect(sidebar).toBeVisible()
  await expect(settings.locator('[data-settings-category]').first()).toBeVisible()
  await expect(settings.locator('.settings-content')).toHaveCount(0)
  await expect(settingsBack(settings)).toHaveCount(0)
  await settings.screenshot({ path: testInfo.outputPath('settings-phone-categories.png') })
  await settings.emulateMedia({ colorScheme: 'dark' })
  await settings.screenshot({ path: testInfo.outputPath('settings-phone-categories-dark.png') })
  await settings.emulateMedia({ colorScheme: 'light' })

  // The rail sits above the categories; choosing a place there lands on its
  // categories, whichever category was open in the place before.
  await settings.locator('[data-settings-place-name="Local"]').click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'sidebar')
  await navItem(settings, 'Macros').click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'list')
  await settingsBack(settings).click()
  await settings.locator('[data-settings-place="device"]').click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'sidebar')
  await expect(navItem(settings, 'Servers')).toBeVisible()
  await settings.locator('[data-settings-place-name="Local"]').click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'sidebar')
  await expect(navItem(settings, 'Macros')).toBeVisible()

  // What a search finds replaces the categories under the field, which keeps focus.
  const search = settingsSearch(settings)
  await search.click()
  await search.pressSequentially('apt-get')
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('apt-get')
  const results = settings.locator('[data-settings-index-results]')
  await expect(results.locator('[data-settings-result]').filter({ hasText: 'Update OS' })).toBeVisible()
  await expect(settings.locator('[data-settings-category]')).toHaveCount(0)
  await settings.screenshot({ path: testInfo.outputPath('settings-phone-search.png') })
  await search.fill('')
  await expect(results).toHaveCount(0)

  // A plain category, then back, then a collection: the collection shows its list.
  await settings.locator('[data-settings-category]').first().click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'detail')
  await expect(settings.locator('.settings-content')).toBeVisible()
  await settingsBack(settings).click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'sidebar')
  await navItem(settings, 'Macros').click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'list')
  await expect(settings.locator('.settings-list-column')).toBeVisible()
  await expect(settingsBack(settings)).toHaveText(/Local/u)

  // Searching from the categories while Macros is open keeps the field's focus.
  await settingsBack(settings).click()
  await expect(shell).toHaveAttribute('data-settings-stage', 'sidebar')
  await search.click()
  await search.pressSequentially('font')
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('font')
  await expect(results).toBeVisible()
  // A search that matches nothing says so under the field.
  await search.pressSequentially('zzqx')
  await expect(search).toBeFocused()
  await expect(results).toContainText('No settings match.')
  await search.fill('')

  // Opened at a macro, a phone shows that macro.
  const url = new URL(settings.url())
  url.searchParams.set('section', 'macros')
  url.searchParams.set('item', 'say-hello')
  await settings.goto(url.toString())
  await expect(shell).toHaveAttribute('data-settings-stage', 'detail')
  await expect(settings.locator('.settings-detail-title')).toHaveText('Say hello to person')
  await expect(settingsBack(settings)).toHaveText(/Macros/u)
})

test('Finding a macro by its script', async ({ appHarness }) => {
  // Macros are the server's: search looks in the place that holds them.
  const settings = await appHarness.openSettingsAt('Local', 'appearance')
  await settingsSearch(settings).fill('apt-get upgrade')
  const result = settings.locator('[data-settings-result]').filter({ hasText: 'Update OS' })
  await expect(result).toContainText('Macros')
  await result.click()
  await expect(navItem(settings, 'Macros')).toHaveAttribute('aria-current', 'true')
  await expect(settingsSearch(settings)).toHaveValue('')
  await expect(settings.locator('.settings-detail-title')).toHaveText('Update OS')
  await expect(settingsBack(settings)).toHaveText(/Macros/u)
  await settingsBack(settings).click()
  await expect(settings.locator('.settings-list-column').getByRole('button', { name: /Update OS/u })).toHaveAttribute('aria-current', 'true')
})

function npmPackArchive(files: Readonly<Record<string, string>>): Buffer {
  const blocks: Buffer[] = []
  for (const [path, contents] of Object.entries(files)) {
    const body = Buffer.from(contents); const header = Buffer.alloc(512); header.write(path, 0, 100, 'utf8'); writeOctal(header, 100, 8, 0o644); writeOctal(header, 108, 8, 0); writeOctal(header, 116, 8, 0); writeOctal(header, 124, 12, body.length); writeOctal(header, 136, 12, 0); header.fill(0x20, 148, 156); header[156] = 0x30; header.write('ustar\0', 257, 6, 'ascii'); header.write('00', 263, 2, 'ascii'); writeOctal(header, 148, 8, header.reduce((sum, byte) => sum + byte, 0)); blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512))
  }
  blocks.push(Buffer.alloc(1024)); return gzipSync(Buffer.concat(blocks))
}

function writeOctal(target: Buffer, offset: number, length: number, value: number): void { const text = value.toString(8).padStart(length - 2, '0'); target.write(`${text} \0`, offset, length, 'ascii') }

test('shows recording settings and saves recording defaults', async ({ appHarness, mainWindow, tempDir }) => {
  const recordingDir = `${tempDir}/settings-recordings`
  const settingsWindow = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'recording-defaults' })

  await expect(settingsWindow.getByRole('heading', { name: 'Session recording' })).toBeVisible()
  await expect(settingsWindow.getByRole('button', { name: /Recording/ })).toBeVisible()

  const recording = settingsWindow.locator('#section-recording-defaults')
  await settingsSwitch(settingsWindow, 'Record new terminals').check()
  await recording.getByLabel('Recording directory', { exact: true }).fill(recordingDir)
  await settingsSwitch(settingsWindow, 'Capture input').check()
  await chooseOption(recording, 'Sensitive input', 'mask')
  await settingsSwitch(settingsWindow, 'Open timeline after saving').check()
  await expect(settingsWindow.locator('.settings-status')).toContainText('Saved')

	await settingsWindow.close()
	const reopened = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'recording-defaults',
	})
	const reopenedRecording = reopened.locator('#section-recording-defaults')
	await expect(settingsSwitch(reopened, 'Record new terminals')).toBeChecked()
	await expect(
		reopenedRecording.getByLabel('Recording directory', { exact: true }),
	).toHaveValue(recordingDir)
	await expect(settingsSwitch(reopened, 'Capture input')).toBeChecked()
	await expect(settingsChoice(reopenedRecording, 'Sensitive input')).toHaveAttribute(
		'data-value',
		'mask',
	)
	await expect(settingsSwitch(reopened, 'Open timeline after saving')).toBeChecked()
})

test('Remote exposure shows App server and Session server with production defaults and explains an invalid value', async ({ appHarness, mainWindow }) => {
  const settingsWindow = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'remote-access-host' })
  const section = settingsWindow.locator('#section-remote-access-host')
  const appServer = section.getByLabel('App server', { exact: true })
  const sessionServer = section.getByLabel('Session server', { exact: true })
  await expect(appServer).toHaveValue('https://app.terminay.com')
  await expect(sessionServer).toHaveValue('https://<session>.terminay.com')
  await expect(section.getByRole('alert')).toHaveCount(0)

  await sessionServer.fill('https://dev.<session>.terminay.com')
  await expect(sessionServer).toHaveAttribute('aria-invalid', 'true')
  await expect(section.getByRole('alert')).toContainText('leftmost label')

  await sessionServer.fill('https://<session>-pr123.dev.terminay.com')
  await appServer.fill('https://app-pr123.dev.terminay.com')
  await expect(section.getByRole('alert')).toHaveCount(0)
  await expect(settingsWindow.locator('.settings-status')).toContainText('Saved')
})

// @covers settings-shortcuts-and-desktop-integration: Settings behaviour and validation
test('normalizes custom file viewer extension defaults', () => {
  expect(normalizeTerminalSettings({}).fileViewer).toEqual(defaultTerminalSettings.fileViewer)

  expect(
    normalizeTerminalSettings({
      fileViewer: {
        customFileExtensions: [
          { extension: '  demo ', defaultMode: 'text' },
          { extension: '.bin', defaultMode: 'hex' },
          { extension: '.demo', defaultMode: 'preview' },
          { extension: '.', defaultMode: 'hex' },
          { extension: '.bad', defaultMode: 'nonsense' },
        ],
        diffLayout: 'unified',
        refreshIntervalSeconds: 9,
      },
    }).fileViewer,
  ).toEqual({
    customFileExtensions: [
      { extension: '.demo', defaultMode: 'text' },
      { extension: '.bin', defaultMode: 'hex' },
      { extension: '.bad', defaultMode: 'preview' },
    ],
    diffLayout: 'unified',
    folderTaskIgnoredDirectories: defaultTerminalSettings.fileViewer.folderTaskIgnoredDirectories,
    refreshIntervalSeconds: 9,
  })
})

test('normalizes dictation settings defaults and bounds', () => {
  expect(normalizeTerminalSettings({}).dictation).toEqual(defaultTerminalSettings.dictation)

  expect(
    normalizeTerminalSettings({
      dictation: {
        enabled: false,
        language: ' en ',
        maxDurationSeconds: 999,
        microphoneDeviceId: ' hd-pro-webcam ',
        model: 'gpt-4o-mini-transcribe',
        prompt: 'Prefer terminal command names.',
        silenceStopSeconds: 0,
      },
    }).dictation,
  ).toEqual({
    endpointUrl: '',
    customModel: '',
    bypassTlsVerification: false,
    enabled: false,
    language: 'en',
    maxDurationSeconds: 300,
    microphoneDeviceId: 'hd-pro-webcam',
    model: 'gpt-4o-mini-transcribe',
	provider: 'openai',
    prompt: 'Prefer terminal command names.',
    silenceStopSeconds: 1,
  })

  expect(
    normalizeTerminalSettings({
      dictation: {
        maxDurationSeconds: 2,
        model: 'invalid',
        silenceStopSeconds: 99,
      },
    }).dictation,
  ).toMatchObject({
    maxDurationSeconds: 5,
    model: defaultTerminalSettings.dictation.model,
    silenceStopSeconds: 15,
  })
})

test('saves custom file extension default tabs in settings', async ({ appHarness, mainWindow }) => {
  const settingsWindow = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'file-viewer-refresh' })

  await expect(settingsWindow.getByRole('heading', { name: 'File viewer' })).toBeVisible()
  await settingsWindow.getByRole('button', { name: 'Add extension' }).click()

  const row = customExtensionRows(settingsWindow).first()
  await row.getByLabel('File extension').fill('.e2eunknown')
  await row.getByLabel('File extension').press('Enter')
  await chooseOption(row, 'Default file viewer tab', 'Text')
  await expect(settingsWindow.locator('.settings-status')).toContainText('Saved')

	await settingsWindow.close()
	const reopened = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'file-viewer-refresh',
	})
	const savedRow = customExtensionRows(reopened).filter({
		has: reopened.locator('input[value=".e2eunknown"]'),
	})
	await expect(savedRow).toHaveCount(1)
	await expect(settingsChoice(savedRow, 'Default file viewer tab')).toHaveAttribute(
		'data-value',
		'text',
	)
})

test('keeps the active terminal visible after changing settings and closing settings', async ({
  appHarness,
  mainWindow,
}) => {
  const sentinel = 'terminay-settings-terminal-survived'

  await writeToActiveTerminal(mainWindow, `printf '${sentinel}\\n'\r`)
  await expect(mainWindow.locator('.xterm-rows')).toContainText(sentinel)

  const settingsWindow = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'typography' })
  const fontSizeInput = settingsField(settingsWindow.locator('#section-typography'), 'Font size').locator(
    'input[type="number"]',
  )

  await fontSizeInput.fill('14')
  await expect(settingsWindow.locator('.settings-status')).toContainText('Saved')
  // The slider beside the number box shows the same value, and sets it.
  const fontSizeSlider = settingsWindow.locator('#section-typography').getByRole('slider', { name: 'Font size', exact: true })
  await expect(fontSizeSlider).toHaveValue('14')
  await fontSizeSlider.focus()
  await settingsWindow.keyboard.press('ArrowRight')
  await expect(fontSizeInput).toHaveValue('15')
  await expect(settingsWindow.locator('.settings-status')).toContainText('Saved')
  await settingsWindow.close()

  await expect(mainWindow.locator('.xterm-rows')).toContainText(sentinel)
})

// @covers settings-shortcuts-and-desktop-integration: Settings behaviour and validation
test('resets settings back to defaults', async ({ appHarness, mainWindow }) => {
  const settingsWindow = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'typography' })
  const dialogs = await appHarness.dialogs(settingsWindow)

  const fontSizeInput = settingsField(settingsWindow.locator('#section-typography'), 'Font size').locator(
    'input[type="number"]',
  )
  await fontSizeInput.fill(String(defaultTerminalSettings.fontSize + 1))
  await expect(settingsWindow.locator('.settings-status')).toContainText('Saved')

  await dialogs.queueConfirm(true)
  await resetSettingsToDefaults(settingsWindow)

  await expect(fontSizeInput).toHaveValue(String(defaultTerminalSettings.fontSize))
  await expect(settingsWindow.locator('.settings-status')).toContainText('Saved')
})


// @covers dictation: Provider-appropriate settings surface
test('custom dictation settings persist endpoint, model and scoped TLS choice', async ({ appHarness, mainWindow }, testInfo) => {
  const settings = await appHarness.openSettingsAt('Local', 'dictation')
  await settings.setViewportSize({ width: 1280, height: 1000 })
  await chooseOption(settings, 'Transcription provider', 'openai-compatible')
  await expect(settings.getByRole('textbox', { name: 'Transcription URL', exact: true })).toBeVisible()
  await expect(settingsSwitch(settings, 'Bypass TLS verification')).not.toBeChecked()
  await settings.getByRole('textbox', { name: 'Transcription URL', exact: true }).fill('https://pop-os:2345/sherpaonnx/v1/audio/transcriptions')
  await settings.getByRole('textbox', { name: 'Model ID', exact: true }).fill('profile:hL9sOEcV4rY37MUWN7BZSDJ2')
  await settingsSwitch(settings, 'Bypass TLS verification').click()
  await expect(settingsSwitch(settings, 'Bypass TLS verification')).toBeChecked()
  await expect(settings.getByRole('textbox', { name: 'API key (optional)', exact: true })).toHaveAttribute('type', 'password')
  await expect(settings.getByText('API key (optional)', { exact: true })).toBeVisible()
  await expect(settings.getByText('Saved', { exact: true })).toBeVisible()
  await expect(settings.getByRole('textbox', { name: 'Model ID', exact: true })).toHaveValue('profile:hL9sOEcV4rY37MUWN7BZSDJ2')
  const path = testInfo.outputPath('openai-compatible-dictation.png')
  await settings.screenshot({ path, fullPage: true })
  await testInfo.attach('OpenAI-compatible dictation settings', { path, contentType: 'image/png' })
  await chooseOption(settings, 'Transcription provider', 'openai')
  await expect(settings.getByRole('textbox', { name: 'Transcription URL', exact: true })).toHaveCount(0)
  await chooseOption(settings, 'Transcription provider', 'openai-compatible')
  await expect(settings.getByRole('textbox', { name: 'Model ID', exact: true })).toHaveValue('profile:hL9sOEcV4rY37MUWN7BZSDJ2')
  // The provider is saved before the window goes.
  await expect(settings.locator('.settings-status')).toHaveText('Saved')
  await settings.close()
  const reopened = await appHarness.openSettingsAt('Local', 'dictation')
  await expect(settingsChoice(reopened, 'Transcription provider')).toHaveAttribute('data-value', 'openai-compatible')
  await expect(reopened.getByRole('textbox', { name: 'Transcription URL', exact: true })).toHaveValue('https://pop-os:2345/sherpaonnx/v1/audio/transcriptions')
  await expect(settingsSwitch(reopened, 'Bypass TLS verification')).toBeChecked()
})
