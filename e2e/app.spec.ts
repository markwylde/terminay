import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { presentNativeRoute, sendAppCommand as sendCanonicalAppCommand } from './support/app'
import { recordShortcut, settingsSearch, settingsSidebar, shortcutMenu, shortcutRow, settingsSaveNow } from './support/settings'

async function sendAppCommand(page: Page, command: string): Promise<void> {
  await sendCanonicalAppCommand(page, command as import('../src/types/terminay').AppCommand)
}

async function openMacroLauncher(page: Page): Promise<void> {
  const launcher = page.getByRole('dialog', { name: 'Command bar' })

  for (let attempt = 0; attempt < 3; attempt++) {
    await sendAppCommand(page, 'open-command-bar')

    try {
      await expect(launcher).toBeVisible({ timeout: 2_000 })
      return
    } catch (error) {
      if (attempt === 2) {
        throw error
      }
    }
  }
}

async function navigateToCommand(page: Page, direction: 'ArrowDown' | 'ArrowUp', title: string, maxSteps = 80): Promise<void> {
	const activeCommand = page.locator('.macro-launcher-item--active')

  for (let step = 0; step < maxSteps; step++) {
		const activeText = await activeCommand.textContent()
    if (activeText?.includes(title)) {
      return
    }

		await page.keyboard.press(direction)
		await page.evaluate(
			() => new Promise<void>((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
			),
		)
  }

  throw new Error(`Failed to navigate to command: ${title}`)
}

async function openChildWindow(
  electronApp: ElectronApplication,
  action: () => Promise<void>,
): Promise<Page> {
  await electronApp.firstWindow()
  const nextWindowPromise = electronApp.waitForEvent('window')
  await action()
  const nextWindow = await nextWindowPromise
  await nextWindow.waitForURL((url) => url.protocol !== 'data:' && url.protocol !== 'about:')
  await nextWindow.waitForLoadState('domcontentloaded')
  return nextWindow
}

async function getAppMenuItemAccelerator(electronApp: ElectronApplication, label: string): Promise<string | null> {
  return electronApp.evaluate(({ Menu }, itemLabel) => {
    const findItem = (items: Electron.MenuItem[]): Electron.MenuItem | null => {
      for (const item of items) {
        if (item.label === itemLabel) {
          return item
        }

        const child = item.submenu ? findItem(item.submenu.items) : null
        if (child) {
          return child
        }
      }

      return null
    }

    const item = Menu.getApplicationMenu() ? findItem(Menu.getApplicationMenu()!.items) : null
    if (!item) {
      throw new Error(`Unable to find menu item: ${itemLabel}`)
    }

    return item.accelerator ?? null
  }, label)
}

test('opens and closes terminal tabs', async ({ mainWindow }) => {
  const closeButtons = mainWindow.getByLabel('Close terminal')
  await expect(closeButtons).toHaveCount(1)

  await expect(mainWindow.locator('.terminay-add-tab-button').first()).toBeVisible()
  await mainWindow.locator('.terminay-add-tab-button').first().click()
  await expect(closeButtons).toHaveCount(2)

  await closeButtons.nth(1).click()
  await expect(closeButtons).toHaveCount(1)
})

test('switches terminals with Ctrl+Tab from inside a terminal on Linux', async ({ mainWindow }) => {
  const isMac = await mainWindow.evaluate(() => navigator.platform.toLowerCase().includes('mac'))
  test.skip(isMac, 'macOS Desktop keeps Alt+Tab')
  const tabs = mainWindow.locator('.project-workspace--active .dv-tab')
  await mainWindow.locator('.terminay-add-tab-button').first().click()
  await expect(tabs).toHaveCount(2)
  await expect(tabs.nth(1)).toHaveClass(/dv-active-tab/)
  await mainWindow.locator('.project-workspace--active .terminal-panel:visible .xterm-helper-textarea').focus()

  await mainWindow.keyboard.down('Control')
  await mainWindow.keyboard.press('Tab')
  const switcher = mainWindow.getByRole('dialog', { name: 'Terminal switcher' })
  await expect(switcher).toBeVisible()
  await expect(switcher.locator('.terminal-switcher-kicker')).toHaveText('Ctrl+Tab')
  await expect(switcher.locator('.terminal-switcher-hint')).toHaveText('Release Ctrl to switch')
  await mainWindow.keyboard.up('Control')

  await expect(switcher).toHaveCount(0)
  await expect(tabs.nth(0)).toHaveClass(/dv-active-tab/)
})

test('opens and closes the file explorer sidebar', async ({ mainWindow }) => {
  const isMac = await mainWindow.evaluate(() => navigator.platform.toLowerCase().includes('mac'))
  const toggleButton = mainWindow.getByLabel('Toggle file explorer')
  const sidebar = mainWindow.locator('.file-explorer-sidebar')

  await expect(sidebar).toHaveCount(0)
  await toggleButton.click()
  await expect(sidebar).toBeVisible()

  await mainWindow.keyboard.press(isMac ? 'Meta+O' : 'Control+O')
  await expect(sidebar).toHaveCount(0)
})

test('opens the settings window', async ({ electronApp, mainWindow }) => {
  const settingsWindow = await openChildWindow(electronApp, async () => {
    await presentNativeRoute(mainWindow, '/?auxiliary=settings', 'settings')
  })

  // The header names the place shown: this device or a server.
  await expect(settingsSidebar(settingsWindow).getByRole('heading', { level: 2 })).toHaveText(/^(This (Mac|PC)|Local)$/u)
  await expect(settingsSearch(settingsWindow)).toBeVisible()
})

// @covers settings-shortcuts-and-desktop-integration: A command has one name
// @covers settings-shortcuts-and-desktop-integration: A command with no shortcut says Not set
// @covers settings-shortcuts-and-desktop-integration: Shortcut recording can be cancelled
test('captures and resets command shortcuts in settings', async ({ electronApp, mainWindow }) => {
  const settingsWindow = await openChildWindow(electronApp, async () => {
    await presentNativeRoute(mainWindow, '/?auxiliary=settings', 'settings')
  })

  await settingsWindow.getByRole('button', { name: /Shortcuts/ }).click()

  const isMac = await settingsWindow.evaluate(() => navigator.platform.toLowerCase().includes('mac'))
  const terminalShortcutRow = shortcutRow(settingsWindow, /^New terminal tab/)
  const record = terminalShortcutRow.getByRole('button', { name: 'Record', exact: true })
  const cancel = terminalShortcutRow.getByRole('button', { name: 'Cancel', exact: true })
  const more = terminalShortcutRow.getByRole('button', { name: 'New terminal tab shortcut' })
  const detail = await terminalShortcutRow.locator('.tds-row-detail').innerText()

  await recordShortcut(terminalShortcutRow)
  await settingsWindow.keyboard.press(isMac ? 'Meta+Y' : 'Control+Y')
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut', 'CmdOrCtrl+Y')
  await expect(record).toBeFocused()
  await expect(terminalShortcutRow.locator('.tds-row-detail')).toHaveText(detail)
  await settingsWindow.keyboard.press('Tab')
  await expect(more).toBeFocused()

  await shortcutMenu(terminalShortcutRow, 'Reset to default')
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T')

  await shortcutMenu(terminalShortcutRow, 'Clear shortcut')
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut', '')
  await expect(terminalShortcutRow.locator('.tds-row-value')).toHaveText('Not set')

  await settingsWindow.getByRole('button', { name: 'Reset all shortcuts' }).click()
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T')

  await recordShortcut(terminalShortcutRow)
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut-listening', 'true')
  await expect(cancel).toHaveAccessibleDescription('Press a key combination, or Esc to cancel.')
  const search = settingsSearch(settingsWindow)
  await search.focus()
  await expect(search).toBeFocused()
  await settingsWindow.keyboard.press('Escape')
  await expect(terminalShortcutRow).not.toHaveAttribute('data-shortcut-listening', 'true')
  await expect(record).toBeFocused()
  await expect(terminalShortcutRow.locator('.tds-row-detail')).toHaveText(detail)
  await settingsWindow.keyboard.press('Tab')
  await expect(more).toBeFocused()
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T')

  await record.click()
  await cancel.click()
  await expect(terminalShortcutRow).not.toHaveAttribute('data-shortcut-listening')
  await expect(record).toBeFocused()
  await settingsWindow.keyboard.press('Tab')
  await expect(more).toBeFocused()
  await settingsWindow.keyboard.press(isMac ? 'Meta+Y' : 'Control+Y')
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T')

  const projectShortcutRow = shortcutRow(settingsWindow, /^New project/)
  await recordShortcut(projectShortcutRow)
  await settingsWindow.keyboard.press(isMac ? 'Meta+T' : 'Control+T')
  await expect(projectShortcutRow).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T')
  await expect(projectShortcutRow.locator('.tds-row-detail')).toHaveText('Also used by New terminal tab')
})

test('updates menu accelerators when command shortcuts are cleared and reset', async ({ electronApp, mainWindow }) => {
  const settingsWindow = await openChildWindow(electronApp, async () => {
    await presentNativeRoute(mainWindow, '/?auxiliary=settings', 'settings')
  })

  await settingsWindow.getByRole('button', { name: /Shortcuts/ }).click()

  const terminalShortcutRow = shortcutRow(settingsWindow, /^New terminal tab/)

  await expect(getAppMenuItemAccelerator(electronApp, 'New terminal tab')).resolves.toBe('CmdOrCtrl+T')

  await shortcutMenu(terminalShortcutRow, 'Clear shortcut')
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut', '')
  await expect.poll(() => getAppMenuItemAccelerator(electronApp, 'New terminal tab')).toBeNull()

  await settingsWindow.getByRole('button', { name: 'Reset all shortcuts' }).click()
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T')
  await expect.poll(() => getAppMenuItemAccelerator(electronApp, 'New terminal tab')).toBe('CmdOrCtrl+T')
})

test('exposes a Window menu for multi-window management', async ({ electronApp }) => {
  const hasWindowMenu = await electronApp.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    if (!menu) {
      return false
    }
    return menu.items.some((item) => item.role === 'windowMenu' || item.label === 'Window')
  })

  expect(hasWindowMenu).toBe(true)
})

test('leads with a Terminay menu and has no File menu', async ({ electronApp, mainWindow }) => {
  await expect(mainWindow.locator('.terminal-panel').first()).toBeVisible()
  const readMenus = () => electronApp.evaluate(({ Menu }) => {
    const items = Menu.getApplicationMenu()?.items ?? []
    const first = items[0]
    return {
      labels: items.map((item) => item.label),
      first: first?.label,
      entries: (first?.submenu?.items ?? [])
        .filter((item) => item.visible && item.type !== 'separator')
        .map((item) => item.label),
    }
  })

  // The application menu is set once the workspace window is up.
  await expect.poll(async () => (await readMenus()).first).toBe('Terminay')
  const menus = await readMenus()
  expect(menus.labels).not.toContain('File')
  expect(menus.entries).toEqual(expect.arrayContaining(['New terminal tab', 'New project', 'Settings']))
  for (const removed of ['Remote control', 'Extensions…', 'Macros', 'Recordings']) {
    expect(menus.entries).not.toContain(removed)
  }
  // A title-bar menu button is for Windows, whose window has no menu row.
  await expect(mainWindow.getByRole('button', { name: 'Application menu' })).toHaveCount(0)
})

test('runs customized app shortcuts from the keyboard', async ({ appHarness, mainWindow }) => {
  // Match the renderer's platform branch exactly. Chromium may report a
  // reduced navigator.platform while Electron's user agent still identifies
  // macOS, which otherwise makes this test send Control instead of Command.
  const isMac = await mainWindow.evaluate(() => navigator.userAgent.includes('Mac'))

  const settingsWindow = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'keyboard-shortcuts' })
  const terminalShortcutRow = shortcutRow(settingsWindow, /^New terminal tab/)
  await recordShortcut(terminalShortcutRow)
  await settingsWindow.keyboard.press(isMac ? 'Meta+Y' : 'Control+Y')
  await expect(terminalShortcutRow).toHaveAttribute('data-shortcut', 'CmdOrCtrl+Y')
  // The shortcut value is commit-gated: once visible, both the selected-server
  // settings and the isolated Desktop device-host projection have completed.
  await expect(settingsWindow.getByText('Saved', { exact: true })).toBeVisible()
  await settingsWindow.close()

  await expect(mainWindow.locator('.project-workspace--active')).toHaveAttribute(
    'data-new-terminal-shortcut',
    'CmdOrCtrl+Y',
  )
  await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(1)
  await mainWindow.bringToFront()
  await mainWindow.locator('.terminal-panel').first().click()
  await mainWindow.keyboard.press(isMac ? 'Meta+Y' : 'Control+Y')
  await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(2)
})

test('opens Settings at Macros', async ({ appHarness, mainWindow }) => {
  const macrosWindow = await appHarness.openMacrosSettings(mainWindow)

  // Macros opens on its list, named by the page's title, with New macro in the page header.
  // The new window loads its own copy of the app first, which is slow on a busy host.
  await expect(macrosWindow.locator('.settings-shell .tds-hd-title').filter({ hasText: /^Macros$/u })).toBeVisible({ timeout: 20_000 })
  await expect(macrosWindow.getByRole('region', { name: 'Macros', exact: true })).toBeVisible()
  await expect(macrosWindow.getByRole('button', { name: 'New macro', exact: true })).toBeVisible()
  await expect(macrosWindow.getByLabel('Filter macros')).toBeVisible()
  // Macros save as they change: there is no Save.
  await expect(macrosWindow.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
})

test('persists server-owned macro edits across child-window reopen', async ({ appHarness, mainWindow }) => {
  const openMacros = () => appHarness.openMacrosSettings(mainWindow)
  const title = `Persistent Macro ${Date.now()}`
  const firstWindow = await openMacros()
  await firstWindow.getByRole('button', { name: 'New macro', exact: true }).click()
  await firstWindow.getByLabel('Macro name').fill(title)
  await settingsSaveNow(firstWindow)
  await firstWindow.close()

  const reopenedWindow = await openMacros()
  await reopenedWindow.getByRole('button', { name: title }).click()
  await expect(reopenedWindow.getByLabel('Macro name')).toHaveValue(title)
})

// @covers macros: Macro composition and launch flow
test('runs a macro from the launcher and records the completed run', async ({ mainWindow }) => {
  await openMacroLauncher(mainWindow)
  await mainWindow.getByRole('button', { name: 'Create a pull request' }).click()

  const macroQueueTrigger = mainWindow.getByLabel('Show macro queue (1)')
  await expect(macroQueueTrigger).toBeVisible()
  await macroQueueTrigger.click()

  const macroQueue = mainWindow.getByRole('menu', { name: 'Macro queue' })
  await expect(macroQueue).toBeVisible()
  await expect(macroQueue.locator('.terminal-tab-macro-run__title')).toHaveText('Create a pull request')
  await expect(macroQueue.locator('.terminal-tab-macro-run__status')).toHaveText('completed')
})

// @covers settings-shortcuts-and-desktop-integration: Command Bar contents
test('prioritizes direct title matches in command bar search', async ({ mainWindow }) => {
  await openMacroLauncher(mainWindow)

  await mainWindow.getByPlaceholder('Search commands…').fill('root')

  const commandButtons = mainWindow.locator('.macro-launcher-list button')
  await expect(commandButtons.first()).toContainText('Set project root folder to working directory')
  await expect(commandButtons.nth(1)).toContainText('Edit active project')
})

test('preserves macro library order in command bar search', async ({ mainWindow }) => {
  await openMacroLauncher(mainWindow)
  await mainWindow.getByPlaceholder('Search commands…').fill('example')

  const macroButtons = mainWindow.locator('.macro-launcher-group', { hasText: 'Macros' }).locator('.macro-launcher-item')
  await expect(macroButtons.first()).toContainText('Update OS')
  await expect(macroButtons.nth(1)).toContainText('Say hello to person')
})

// @covers settings-shortcuts-and-desktop-integration: Command Bar contents
test('shows current key bindings in the command bar', async ({ mainWindow }) => {
  await openMacroLauncher(mainWindow)

  const isMac = await mainWindow.evaluate(() => navigator.platform.toLowerCase().includes('mac'))
  const expectedTerminalShortcut = isMac ? '⌘T' : 'Ctrl+T'
  const expectedClearShortcut = isMac ? '⌘K' : 'Ctrl+K'

  // Sentence case makes these titles match workspace controls too, so the command bar is named.
  const launcher = mainWindow.getByRole('dialog', { name: 'Command bar' })
  await expect(launcher.getByRole('button', { name: /New terminal tab/ })).toContainText(expectedTerminalShortcut)
  await expect(launcher.getByRole('button', { name: /Clear terminal/ })).toContainText(expectedClearShortcut)
})

test('scrolls the active command into view during keyboard navigation', async ({ mainWindow }) => {
  await openMacroLauncher(mainWindow)

  const commandList = mainWindow.locator('.macro-launcher-list')
	await commandList.evaluate((element) => { element.style.maxHeight = '120px' })

  expect(await commandList.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)

  await navigateToCommand(mainWindow, 'ArrowDown', 'Say hello to person')

  await expect(commandList.locator('.macro-launcher-item--active')).toContainText('Say hello to person')
  await expect.poll(async () => commandList.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
})

test('scrolls the active command into view when navigating upward', async ({ mainWindow }) => {
  await openMacroLauncher(mainWindow)

  const commandList = mainWindow.locator('.macro-launcher-list')
	await commandList.evaluate((element) => { element.style.maxHeight = '120px' })

  await navigateToCommand(mainWindow, 'ArrowDown', 'Say hello to person')
	const downwardScrollTop = await commandList.evaluate((element) => element.scrollTop)

  await navigateToCommand(mainWindow, 'ArrowUp', 'Update OS')

  await expect(commandList.locator('.macro-launcher-item--active')).toContainText('Update OS')
  await expect.poll(async () => commandList.evaluate((element) => element.scrollTop)).toBeLessThan(downwardScrollTop)
})
