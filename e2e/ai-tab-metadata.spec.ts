import type { Page } from '@playwright/test'
import { normalizeTerminalSettings } from '../src/terminalSettings'
import type { AiTabMetadataProvider } from '../src/types/terminay'
import { expect, test } from './fixtures'
import { pickOption, readyAiSettings, settingsChoice, settingsField } from './support/settings'
import { sendAppCommand } from './support/app'
import {
  activateDockTab,
  cancelEditWindow,
  contextMenuItem,
  openTerminalEditWindow,
  submitEditWindow,
} from './support/ui'
import { typeInVisibleTerminal } from './support/terminal-input'

const isRealCodexRun = process.env.TERMINAY_TEST_USE_REAL_CODEX === '1'
const isRealClaudeCodeRun = process.env.TERMINAY_TEST_USE_REAL_CLAUDE_CODE === '1'
const isRealProviderRun = isRealCodexRun || isRealClaudeCodeRun

function aiMetadataField(page: Page, label: string) {
  return settingsField(page.locator('#section-ai-tab-metadata'), label)
}

function aiMetadataSelect(page: Page, label: string) {
  return settingsChoice(page.locator('#section-ai-tab-metadata'), label)
}

async function writeToActiveTerminal(page: Page, data: string): Promise<void> {
  await typeInVisibleTerminal(page, data)
}

type SettingsHarness = { openSettingsWindow: (options: { page: Page; sectionId: string }) => Promise<Page> }

async function openMetadataSettings(appHarness: SettingsHarness, page: Page): Promise<Page> {
  const settings = await appHarness.openSettingsWindow({ page, sectionId: 'ai-tab-metadata' })
  await readyAiSettings(settings, settings.getByRole('heading', { name: 'Tab metadata' }))
  return settings
}

async function firstAiProviderModel(
  appHarness: SettingsHarness,
  page: Page,
  provider: AiTabMetadataProvider,
): Promise<string> {
  const settingsWindow = await openMetadataSettings(appHarness, page)
  await pickOption(aiMetadataSelect(settingsWindow, 'Set title with AI'), provider)
  const model = await aiMetadataSelect(settingsWindow, 'Title model').getAttribute('data-value')
  if (!model) {
    throw new Error(`No ${provider} model is available for AI tab metadata tests.`)
  }
  await settingsWindow.close()
  return model
}

async function configureAiTabMetadata(
  appHarness: SettingsHarness,
  page: Page,
  provider: 'claudeCode' | 'codex' = 'codex',
  model = 'codex-test-model',
) {
  const settings = await openMetadataSettings(appHarness, page)
  await pickOption(aiMetadataSelect(settings, 'Set title with AI'), provider)
  await pickOption(aiMetadataSelect(settings, 'Title model'), model)
  await pickOption(aiMetadataSelect(settings, 'Set note with AI'), provider)
  await pickOption(aiMetadataSelect(settings, 'Note model'), model)
  await expect(settings.locator('.settings-status')).toContainText('Saved')
  await settings.close()
}

async function setAiMock(page: Page, options?: {
	error?: string | null
	hold?: boolean
	models?: readonly Readonly<{ id: string; label: string }>[]
}) {
  if (isRealProviderRun) {
    return
  }

  await page.evaluate(async (nextOptions) => {
		if (!window.terminayAiMetadataTest) {
			throw new Error('AI metadata test seam is unavailable')
		}

		await window.terminayAiMetadataTest.setMock({
			error: nextOptions?.error ?? null,
			hold: nextOptions?.hold ?? false,
			models: nextOptions?.models ?? [
        { id: 'codex-test-model', label: 'Codex Test Model' },
        { id: 'codex-alt-model', label: 'Codex Alt Model' },
        { id: 'claude-test-model', label: 'Claude Test Model' },
      ],
      noteResult: 'Reviewing package warnings from the latest build.',
      titleResult: 'Build Warnings',
    })
  }, options ?? null)
}

async function runCommandBarItem(page: Page, title: string) {
  await page.getByLabel('Search commands').fill(title.toLowerCase())
  const item = page.locator('.macro-launcher-item').filter({
    has: page.locator('.macro-launcher-item-title', { hasText: title }),
  })
  await expect(item).toBeVisible()
  await item.click()
  await expect(page.getByRole('dialog', { name: 'Command bar' })).toHaveCount(0)
}

test.describe('AI tab metadata settings', () => {
  test.skip(isRealProviderRun, 'Mocked settings coverage is skipped during focused real provider runs.')

  test('normalizes defaults and invalid AI tab metadata settings', () => {
    expect(normalizeTerminalSettings({}).aiTabMetadata).toEqual({
      title: { provider: 'disabled', claudeCodeModel: '', codexModel: '' },
      note: { provider: 'disabled', claudeCodeModel: '', codexModel: '' },
    })

    expect(
      normalizeTerminalSettings({
        aiTabMetadata: {
          title: { provider: 'nonsense', codexModel: '  keep-title-model  ' },
          note: {
            provider: 'claudeCode',
            claudeCodeModel: '  keep-claude-model  ',
            codexModel: '  keep-note-model  ',
          },
        },
      }).aiTabMetadata,
    ).toEqual({
      title: { provider: 'disabled', claudeCodeModel: '', codexModel: 'keep-title-model' },
      note: { provider: 'claudeCode', claudeCodeModel: 'keep-claude-model', codexModel: 'keep-note-model' },
    })
  })

  // @covers ai-tab-metadata: Independent title and note settings
  test('shows disabled defaults and reveals Codex model dropdowns', async ({ appHarness, mainWindow }) => {
    await setAiMock(mainWindow)
    const settingsWindow = await openMetadataSettings(appHarness, mainWindow)

    await expect(aiMetadataSelect(settingsWindow, 'Set title with AI')).toHaveAttribute('data-value', 'disabled')
    await expect(aiMetadataSelect(settingsWindow, 'Set note with AI')).toHaveAttribute('data-value', 'disabled')
    await expect(aiMetadataField(settingsWindow, 'Title model')).toHaveCount(0)

    await pickOption(aiMetadataSelect(settingsWindow, 'Set title with AI'), 'codex')
    await expect(aiMetadataField(settingsWindow, 'Title model')).toBeVisible()
    await expect(aiMetadataSelect(settingsWindow, 'Title model')).toHaveAttribute('data-value', 'codex-test-model')

    await pickOption(aiMetadataSelect(settingsWindow, 'Set note with AI'), 'claudeCode')
    await expect(aiMetadataField(settingsWindow, 'Note model')).toBeVisible()
    await expect(aiMetadataSelect(settingsWindow, 'Note model')).toHaveAttribute('data-value', 'codex-test-model')
  })

	// @covers ai-tab-metadata: Settings model-list presentation
	test('keeps provider selected when model loading fails', async ({ appHarness, mainWindow }) => {
		await setAiMock(mainWindow, { models: [] })
    const settingsWindow = await openMetadataSettings(appHarness, mainWindow)

    await pickOption(aiMetadataSelect(settingsWindow, 'Set note with AI'), 'codex')
    await expect(aiMetadataSelect(settingsWindow, 'Set note with AI')).toHaveAttribute('data-value', 'codex')
    await expect(settingsWindow.getByText('No Codex models are available.')).toBeVisible()
  })
})

test.describe('AI tab metadata command bar actions', () => {
  test.skip(isRealProviderRun, 'Mocked command coverage is skipped during focused real provider runs.')

  // @covers ai-tab-metadata: AI metadata commands
  test('generates a terminal title and note from the Command bar', async ({ appHarness, mainWindow }) => {
    await setAiMock(mainWindow)
    await configureAiTabMetadata(appHarness, mainWindow)

    await appHarness.openMacroLauncher(mainWindow)
    await runCommandBarItem(mainWindow, 'Set tab title with AI')
    await expect(mainWindow.locator('.project-workspace--active .terminal-tab-title').first()).toHaveText('Build Warnings')

    await appHarness.openMacroLauncher(mainWindow)
    await runCommandBarItem(mainWindow, 'Set tab note with AI')
    await expect(mainWindow.getByRole('textbox', { name: 'Terminal note' })).toHaveValue(
      'Reviewing package warnings from the latest build.',
    )
  })

  // @covers ai-tab-metadata: Canonical metadata mutation
  test('keeps a generated title after the workspace reconciles with the server', async ({ appHarness, mainWindow }) => {
    await setAiMock(mainWindow)
    await configureAiTabMetadata(appHarness, mainWindow)

    const tabTitles = mainWindow.locator('.project-workspace--active .terminal-tab-title')
    await expect(tabTitles.first()).toHaveText('Terminal 1')

    await tabTitles.first().click({ button: 'right' })
    await contextMenuItem(mainWindow, 'Set tab title with AI').click()
    await expect(tabTitles.first()).toHaveText('Build Warnings')

    // Opening another terminal changes the server workspace snapshot, which
    // reconciles every presented panel against its canonical server title.
    await sendAppCommand(mainWindow, 'new-terminal')
    await expect(tabTitles).toHaveCount(2)
    await expect(tabTitles.filter({ hasText: 'Terminal 2' })).toHaveCount(1)

    await expect(tabTitles.filter({ hasText: 'Build Warnings' })).toHaveCount(1)
    await expect(tabTitles.filter({ hasText: 'Terminal 1' })).toHaveCount(0)
  })

  // @covers ai-tab-metadata: Generation progress indication
  test('shows a pending indication while generating without changing the title', async ({ appHarness, mainWindow }) => {
    await setAiMock(mainWindow, { hold: true })
    await configureAiTabMetadata(appHarness, mainWindow)

    const title = mainWindow.locator('.project-workspace--active .terminal-tab-title').first()
    await title.click({ button: 'right' })
    await contextMenuItem(mainWindow, 'Set tab title with AI').click()
    await expect(title).toHaveText('Generating…')

    // The indication is this client's presentation only: the editor still
    // offers the terminal's real title, which nobody has named.
    const editWindow = await openTerminalEditWindow(mainWindow)
    const nameField = editWindow.getByRole('textbox', { name: 'Name', exact: true })
    await expect(nameField).toHaveValue('')
    await expect(nameField).toHaveAttribute('placeholder', 'Terminal 1')
    await cancelEditWindow(editWindow)

    await setAiMock(mainWindow)
    await expect(title).toHaveText('Build Warnings')
  })

  test('keeps a manual rename made while a title is generating', async ({ appHarness, mainWindow }) => {
    await setAiMock(mainWindow, { hold: true })
    await configureAiTabMetadata(appHarness, mainWindow)

    const title = mainWindow.locator('.project-workspace--active .terminal-tab-title').first()
    await title.click({ button: 'right' })
    await contextMenuItem(mainWindow, 'Set tab title with AI').click()
    await expect(title).toHaveText('Generating…')

    const editWindow = await openTerminalEditWindow(mainWindow)
    await editWindow.getByRole('textbox', { name: 'Name', exact: true }).fill('Mine')
    await submitEditWindow(editWindow)

    await setAiMock(mainWindow)
    await expect(mainWindow.locator('.error-banner')).toContainText('your edit was kept')
    await expect(title).toHaveText('Mine')
  })

  // @covers ai-tab-metadata: Canonical metadata mutation
  test('keeps a generated title and note after the window reloads', async ({ appHarness, mainWindow }) => {
    await setAiMock(mainWindow)
    await configureAiTabMetadata(appHarness, mainWindow)

    await appHarness.openMacroLauncher(mainWindow)
    await runCommandBarItem(mainWindow, 'Set tab title with AI')
    const title = mainWindow.locator('.project-workspace--active .terminal-tab-title').first()
    await expect(title).toHaveText('Build Warnings')

    await appHarness.openMacroLauncher(mainWindow)
    await runCommandBarItem(mainWindow, 'Set tab note with AI')
    const note = mainWindow.getByRole('textbox', { name: 'Terminal note' })
    await expect(note).toHaveValue('Reviewing package warnings from the latest build.')

    await mainWindow.reload({ waitUntil: 'domcontentloaded' })
    await expect(title).toHaveText('Build Warnings')
    await expect(note).toHaveValue('Reviewing package warnings from the latest build.')
  })

  test('keeps a typed note through reconciles and after the window reloads', async ({ mainWindow }) => {
    const title = mainWindow.locator('.project-workspace--active .terminal-tab-title').first()
    await title.click({ button: 'right' })
    await contextMenuItem(mainWindow, 'Add note').click()

    const note = mainWindow.getByRole('textbox', { name: 'Terminal note' })
    await note.pressSequentially('Watching the deploy', { delay: 40 })
    await expect(note).toHaveValue('Watching the deploy')

    // Opening another terminal reconciles every panel against server state;
    // it must not rewind what was typed.
    await sendAppCommand(mainWindow, 'new-terminal')
    await expect(mainWindow.locator('.project-workspace--active .terminal-tab-title')).toHaveCount(2)
    // The new tab is drawn as soon as the server publishes it and made active
    // a moment later; a click on Terminal 1 before then would be undone.
    await expect(
      mainWindow.locator('.project-workspace--active .terminal-tab-content--active .terminal-tab-title'),
    ).not.toHaveText('Terminal 1')
    await activateDockTab(mainWindow, 'Terminal 1')
    await expect(note).toHaveValue('Watching the deploy')

    await mainWindow.reload({ waitUntil: 'domcontentloaded' })
    await activateDockTab(mainWindow, 'Terminal 1')
    await expect(note).toHaveValue('Watching the deploy')
  })

  // @covers ai-tab-metadata: AI metadata commands
  // @covers ai-tab-metadata: Failure behaviour
  test('leaves metadata unchanged when disabled or when the provider fails', async ({ appHarness, mainWindow }) => {
    const title = mainWindow.locator('.project-workspace--active .terminal-tab-title').first()
    await expect(title).toHaveText('Terminal 1')

    await appHarness.openMacroLauncher(mainWindow)
    await runCommandBarItem(mainWindow, 'Set tab title with AI')
    await expect(mainWindow.locator('.error-banner')).toContainText('Enable an AI provider')
    await expect(title).toHaveText('Terminal 1')

    await mainWindow.locator('.error-banner').getByRole('button', { name: 'Dismiss error' }).click()
    await expect(mainWindow.locator('.error-banner')).toHaveCount(0)

    await configureAiTabMetadata(appHarness, mainWindow)
    await setAiMock(mainWindow, { error: 'Codex test failure' })
    await appHarness.openMacroLauncher(mainWindow)
    await runCommandBarItem(mainWindow, 'Set tab title with AI')
    await expect(mainWindow.locator('.error-banner')).toContainText('Codex test failure')
    await expect(title).toHaveText('Terminal 1')
  })
})

test.describe('AI tab metadata real Codex integration', () => {
  test.skip(!isRealCodexRun, 'Real Codex integration is opt-in for CI and local provider smoke tests.')

  test('generates a terminal title and note with Codex @real-codex', async ({ appHarness, mainWindow }) => {
    const model = await firstAiProviderModel(appHarness, mainWindow, 'codex')
    await configureAiTabMetadata(appHarness, mainWindow, 'codex', model)
    await runRealProviderGenerationAssertions(appHarness, mainWindow)
  })
})

test.describe('AI tab metadata real Claude Code integration', () => {
  test.skip(!isRealClaudeCodeRun, 'Real Claude Code integration is opt-in for CI and local provider smoke tests.')

  test('generates a terminal title and note with Claude Code @real-claude-code', async ({ appHarness, mainWindow }) => {
    const model = await firstAiProviderModel(appHarness, mainWindow, 'claudeCode')
    await configureAiTabMetadata(appHarness, mainWindow, 'claudeCode', model)
    await runRealProviderGenerationAssertions(appHarness, mainWindow)
  })
})

async function runRealProviderGenerationAssertions(
  appHarness: { openMacroLauncher: (page?: Page, options?: { attempts?: number }) => Promise<void> },
  mainWindow: Page,
) {
    await writeToActiveTerminal(
      mainWindow,
      "printf 'build completed successfully\\nunit tests passed\\ncoverage report generated\\n'\r",
    )
    await expect(mainWindow.locator('.xterm-rows')).toContainText('coverage report generated')

    await appHarness.openMacroLauncher(mainWindow)
    await runCommandBarItem(mainWindow, 'Set tab title with AI')

    const title = mainWindow.locator('.project-workspace--active .terminal-tab-title').first()
    await expect
      .poll(async () => ((await title.textContent()) ?? '').trim(), { timeout: 120_000 })
      .toMatch(/^(?!Terminal 1$)(?!Generating\.\.\.$)\S/)
    expect(((await title.textContent()) ?? '').trim().length).toBeLessThanOrEqual(64)

    await appHarness.openMacroLauncher(mainWindow)
    await runCommandBarItem(mainWindow, 'Set tab note with AI')

    const note = mainWindow.getByRole('textbox', { name: 'Terminal note' })
    await expect
      .poll(async () => ((await note.inputValue()) ?? '').trim(), { timeout: 120_000 })
      .toMatch(/\S/)
    expect(((await note.inputValue()) ?? '').trim().length).toBeLessThanOrEqual(1200)
}
