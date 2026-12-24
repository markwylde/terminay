import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Settings is a design-system sidebar page. These helpers find its parts the
 * way a person does: by name and role.
 */

type Scope = Page | Locator

const exactly = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}$`, 'u')

/** The pane that lists a place's categories. Hidden while a narrow window shows a page. */
export function settingsSidebar(scope: Scope): Locator {
  return scope.locator('.settings-shell .tds-panes[data-kind="sidebar"] > .tds-pane').first()
}

/** A category in the sidebar. It carries `aria-current="true"` while it is shown beside the sidebar. */
export function settingsCategory(scope: Scope, label: string): Locator {
  return scope.locator('[data-settings-category]').filter({ hasText: exactly(label) })
}

/** The number a collection category shows at the end of its row. */
export function settingsCategoryCount(scope: Scope, label: string): Locator {
  return settingsCategory(scope, label).locator('xpath=ancestor::div[contains(@class, "tds-row")][1]').locator('.tds-row-value')
}

/** The sidebar's group headings, in order. */
export function settingsCategoryGroups(scope: Scope): Locator {
  return settingsSidebar(scope).locator('nav h3')
}

/** The categories under one group heading, in order. */
export async function settingsCategoriesIn(scope: Scope, group: string): Promise<string[]> {
  return settingsSidebar(scope)
    .locator('nav')
    .last()
    .evaluate((nav, wanted) => {
      const names: string[] = []
      let current = ''
      for (const place of Array.from(nav.children)) {
        const heading = place.querySelector('h3')
        if (heading) current = heading.textContent ?? ''
        const category = place.querySelector('[data-settings-category]')
        if (category && current === wanted) names.push(category.textContent ?? '')
      }
      return names
    }, group)
}

/** The title of the page shown beside (or, in a narrow window, in place of) the categories. */
export function settingsPageTitle(scope: Scope): Locator {
  return scope.locator('.settings-shell .tds-panes[data-kind="sidebar"] > .tds-pane:last-child > .tds-header .tds-hd-title')
}

/** The search field above the categories. */
export function settingsSearch(scope: Scope): Locator {
  return scope.getByLabel(/^Search .+ settings$/u)
}

/** The link back to the previous level, in a window too narrow to show both. */
export function settingsBack(scope: Scope): Locator {
  return scope.locator('.settings-shell .tds-back')
}

const pageOf = (scope: Scope): Page => ('page' in scope ? scope.page() : scope)

/**
 * One setting and everything drawn for it. A string is the setting's exact
 * label; a pattern is matched against the setting's whole text, label first.
 */
export function settingsField(scope: Scope, label: string | RegExp): Locator {
  return scope
    .locator('[data-settings-field]')
    .filter(typeof label === 'string' ? { has: pageOf(scope).getByText(label, { exact: true }) } : { hasText: label })
}

/** A choice (the design system's replacement for a select), by its label. */
export function settingsChoice(scope: Scope, label: string): Locator {
  return scope.getByRole('combobox', { name: label, exact: true })
}

/**
 * Chooses an option the way a person does: presses the choice named `label`,
 * then the option. `option` is the option's name, or the value it stores.
 */
export async function chooseOption(scope: Scope, label: string, option: string): Promise<void> {
  await pickOption(settingsChoice(scope, label), option)
}

/** As `chooseOption`, for a choice already found. */
export async function pickOption(choice: Locator, option: string): Promise<void> {
  await choice.click()
  const list = choice.page().getByRole('listbox')
  const byName = list.getByRole('option', { name: option, exact: true })
  const byValue = list.locator(`[role="option"][data-value=${JSON.stringify(option)}]`)
  await byName.or(byValue).first().click()
  await expect(list).toHaveCount(0)
}

/** An on/off setting, by its label. */
export function settingsSwitch(scope: Scope, label: string): Locator {
  return scope.getByRole('switch', { name: label, exact: true })
}

/** Opens the page's More menu and resets the place's settings. */
export async function resetSettingsToDefaults(page: Page): Promise<void> {
  await page.locator('[data-settings-more]').click()
  await page.getByRole('menuitem', { name: /^Reset to defaults/u }).click()
}

/** A command's row under Shortcuts. `data-shortcut` holds the accelerator it stores. */
export function shortcutRow(scope: Scope, command: RegExp): Locator {
  return settingsField(scope, command).locator('[data-shortcut]')
}

/** Starts recording a shortcut for the row's command. The next keys pressed become it. */
export async function recordShortcut(row: Locator): Promise<void> {
  await row.getByRole('button', { name: 'Record', exact: true }).click()
}

/** Chooses from the row's More menu. */
export async function shortcutMenu(row: Locator, item: 'Clear shortcut' | 'Reset to default'): Promise<void> {
  await row.getByRole('button', { name: / shortcut$/u }).click()
  await row.page().getByRole('menuitem', { name: item, exact: true }).click()
}

/** A category's heading row in the Macros or Workflows library. */
export function libraryCategory(scope: Scope, category: string): Locator {
  return scope.locator(`[data-macro-category=${JSON.stringify(category)}] .macro-library-category`)
}

/** The More button of a library category. A mouse sees it once the category is pointed at. */
export function libraryCategoryMore(scope: Scope, category: string): Locator {
  return libraryCategory(scope, category).getByRole('button', { name: `${category} category`, exact: true })
}

/** Chooses from a library category's More menu, the way a person does: point, press More, press the item. */
export async function libraryCategoryMenu(scope: Scope, category: string, item: string): Promise<void> {
  await libraryCategory(scope, category).hover()
  await libraryCategoryMore(scope, category).click()
  // By the item's label: an item may also carry a line of detail under it.
  const page = pageOf(scope)
  await page
    .getByRole('menuitem')
    .filter({ has: page.locator('.tds-item-label', { hasText: exactly(item) }) })
    .click()
}

/**
 * A button in the page header beside the categories: a collection's add
 * action while its list is shown, or an open item's own controls.
 */
export function settingsHeaderAction(scope: Scope, name: string | RegExp): Locator {
  return scope
    .locator('.settings-shell .tds-panes[data-kind="sidebar"] > .tds-pane:last-child > .tds-header .tds-hd-actions')
    .getByRole('button', typeof name === 'string' ? { name, exact: true } : { name })
}

/**
 * Returns a collection to its list when an item of it is open: an item
 * replaces the list, and its back link is named for the collection.
 */
export async function settingsBackToList(page: Page, collection: string): Promise<void> {
  const back = page.locator('.settings-shell .tds-back').filter({ hasText: exactly(collection) })
  if ((await back.count()) > 0 && (await back.isVisible())) await back.click()
}

/** What the page header says about saving: the one status in it that says anything. */
export function settingsSaveStatus(scope: Scope): Locator {
  return scope.locator('.settings-shell .tds-hd-actions').getByRole('status').filter({ hasText: /\S/u })
}

/** Sends what is waiting, as ⌘S or Ctrl+S does, and waits until the server has it. */
export async function settingsSaveNow(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+s')
  await expect(settingsSaveStatus(page)).toHaveText('Saved')
}

/** Open the AI detail when Settings presents its category index. */
export async function readyAiSettings(page: Page, field: Locator): Promise<Locator> {
  const ready = { timeout: 60_000 }
  const index = page.locator('[data-settings-stage="sidebar"]')
  const category = settingsCategory(index, 'AI')
  await expect(field.or(category).filter({ visible: true }).first()).toBeVisible(ready)
  if (!(await field.isVisible())) await category.click()
  await expect(field).toBeVisible(ready)
  const status = settingsSaveStatus(page)
  await expect(status).toHaveText('Saved', ready)
  return status
}

export async function readyAgentStatusSetting(page: Page): Promise<{ toggle: Locator; status: Locator }> {
  const toggle = settingsSwitch(page, 'Agent status and sidebar')
  const status = await readyAiSettings(page, toggle)
  return { toggle, status }
}

/** Set this device's appearance through the host, as Settings does. */
export async function setDeviceAppearance(page: Page, appearance: 'dark' | 'light' | 'system'): Promise<void> {
  await page.evaluate(async (value) => {
    const host = window.terminayHost
    if (!host) throw new Error('canonical Terminay host is unavailable')
    const context = await host.getContext()
    await host.requestAction({
      bridgeVersion: context.hostBridgeVersion,
      profileId: context.profileId,
      schemaVersion: context.schemaVersion,
      serverId: context.serverId,
      sourceId: context.sourceId,
      userGesture: true,
      windowId: context.windowId,
      action: { type: 'device.settings.update', settings: { appearance: value } },
    })
  }, appearance)
  await expect(page.locator('html')).toHaveAttribute('data-tds-theme', /^(dark|light)$/)
}

/** Visit each gallery page through the same Settings window. Start wide so
 * the sidebar is available even if the previous check used a phone width. */
export async function visitSettingsCategory(page: Page, place: string, categoryId: string) {
  await page.setViewportSize({ width: 1280, height: 820 })
  const tile = page.locator(place === 'device' ? '[data-settings-place="device"]' : `[data-settings-place-name="${place}"]`)
  if ((await tile.getAttribute('aria-pressed')) !== 'true') await tile.click()
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
  const category = page.locator(`[data-settings-category="${categoryId}"]`)
  await category.click()
  await expect(category).toHaveAttribute('aria-current', 'true')
}
