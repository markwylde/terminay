import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, OWN_APP, test } from './fixtures'
import { createDialogController } from './support/dialogs'
import {
  chooseOption,
  libraryCategoryMenu,
  libraryCategoryMore,
  settingsBackToList,
  settingsCategory,
  settingsChoice,
  settingsPageTitle,
  settingsSaveNow,
  settingsSaveStatus,
} from './support/settings'
import { setProjectRoot } from './support/ui'

const script = (page: Page) => page.getByLabel('Text to type')
const libraryItem = (page: Page, title: string) => page.locator('.macro-nav-item', { hasText: title })
const saveState = settingsSaveStatus
const save = settingsSaveNow
const NOT_SAVED_PROMPT = 'Discard changes that are not saved?'
const preview = (page: Page) => page.getByTestId('macro-preview')
const sequence = (page: Page) => preview(page).locator('.macro-preview-sequence li')
const inputRow = (page: Page, name: string) => page.locator(`[data-input-name="${name}"]`)
const token = (page: Page, type: string) => page.locator(`.macro-token[data-step-type="${type}"]`)
const categoryHeader = (page: Page, category: string) =>
  page.locator(`[data-macro-category="${category}"] .macro-library-category`)

/** The list of macros, which an open macro replaces. */
const backToList = (page: Page) => settingsBackToList(page, 'Macros')

async function newMacro(page: Page, title: string): Promise<void> {
  // New macro is the list's action: an open macro is left for the list first.
  await backToList(page)
  await page.getByRole('button', { name: 'New macro', exact: true }).click()
  await page.getByLabel('Macro name').fill(title)
}

/**
 * Drag with the mouse and let go only once `armed` shows the drop it will take.
 * A native drop is lost if the button is released before the target has
 * accepted a dragover, which a busy runner can take a while to deliver.
 */
async function dragAndDrop(
  page: Page,
  source: Locator,
  target: Locator,
  armed: Locator,
  armedClass: RegExp,
  targetPosition?: { x: number; y: number },
): Promise<void> {
  const from = await source.boundingBox()
  const to = await target.boundingBox()
  if (from === null || to === null) throw new Error('A drag end is not on screen.')
  const startX = from.x + from.width / 2
  const startY = from.y + from.height / 2
  const endX = to.x + (targetPosition?.x ?? to.width / 2)
  const endY = to.y + (targetPosition?.y ?? to.height / 2)
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 6, startY + 6, { steps: 3 })
  // Each pass moves the pointer, so the target gets a fresh dragover.
  let nudge = 0
  await expect(async () => {
    nudge = nudge === 0 ? 1 : 0
    await page.mouse.move(endX + nudge, endY, { steps: 3 })
    await expect(armed).toHaveClass(armedClass, { timeout: 250 })
  }).toPass({ timeout: 5_000 })
  await page.mouse.up()
}

const MACRO_DROP = /macro-library-category--drop/
const ITEM_DROP = /macro-nav-item--drop/
const GROUP_DROP_BEFORE = /macro-library-group--drop-before/
const GROUP_DROP_AFTER = /macro-library-group--drop-after/

/** Reload the window so what is shown is what the server stored. */
async function reopen(page: Page, title: string): Promise<void> {
  await page.reload()
  // Settings reopens at Macros on its list; the macro opens from there.
  await backToList(page)
  await libraryItem(page, title).getByRole('button').click()
  await expect(page.getByLabel('Macro name')).toHaveValue(title)
}

/** Deliver a paste or drop carrying the given data, as the browser would. */
async function deliver(target: Locator, type: 'paste' | 'drop', data: Record<string, string>): Promise<void> {
  await target.evaluate(
    (element, { type, data }) => {
      const transfer = new DataTransfer()
      for (const [format, value] of Object.entries(data)) transfer.setData(format, value)
      const event =
        type === 'paste'
          ? new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
          : new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true })
      element.dispatchEvent(event)
    },
    { type, data },
  )
}

// @covers macros: Macros window library
// @covers macros: Macros save as they change
test('creates a prompt macro by typing', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'E2E Prompt')
  await macros.getByLabel('Description').fill('Created by the macros e2e coverage pass.')
  await script(macros).first().fill('Create a pull request and get it green.')

  // One text block and nothing else: the macro is a single typed step.
  await expect(sequence(macros)).toHaveCount(1)
  await expect(sequence(macros).first()).toHaveText('Create a pull request and get it green.')
  // A script waits until it is left; going back to the list leaves it.
  await expect(saveState(macros)).toHaveText('Not saved yet')
  await backToList(macros)
  await expect(saveState(macros)).toHaveText('Saved')
  await expect(libraryItem(macros, 'E2E Prompt').locator('.macro-nav-item-unsaved')).toHaveCount(0)

  await reopen(macros, 'E2E Prompt')
  await expect(script(macros).first()).toHaveValue('Create a pull request and get it green.')
  await expect(macros.getByLabel('Description')).toHaveValue('Created by the macros e2e coverage pass.')
})

test('shows a starter macro as text, inputs and a preview', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await libraryItem(macros, 'Say hello to person').getByRole('button').click()
  await expect(macros.getByLabel('Macro name')).toHaveValue('Say hello to person')
  await expect(script(macros).first()).toHaveValue('Say hello to {{Name of person}} with a {{Emoji}} emoji')
  await expect(inputRow(macros, 'Name of person').getByLabel('Label for Name of person')).toHaveValue('Name of person')
  await expect(settingsChoice(inputRow(macros, 'Emoji'), 'Type')).toHaveAttribute('data-value', 'emoji')
  // The input with no default shows as its label; the one with a default shows the value.
  await expect(sequence(macros).first()).toHaveText('Say hello to Name of person with a 👋 emoji')

  // A multi-step starter macro is the same document, with tokens between the text.
  await backToList(macros)
  await libraryItem(macros, 'Update OS').getByRole('button').click()
  await expect(token(macros, 'key')).toHaveCount(2)
  await expect(token(macros, 'wait_inactivity')).toHaveCount(1)
  await expect(sequence(macros)).toHaveText([
    'sudo apt-get update',
    'presses Enter',
    'waits for 3s of quiet',
    'sudo apt-get upgrade -y',
    'presses Enter',
  ])
})

// @covers macros: Macro script editor
test('inserts a wait with the slash menu', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'Slash Macro')
  await script(macros).first().click()
  await macros.keyboard.type('npm test')
  await macros.keyboard.press('Enter')
  await macros.keyboard.type('/')
  const menu = macros.getByRole('listbox', { name: 'Insert a step' })
  await expect(menu.getByRole('option')).toHaveCount(4)
  await macros.keyboard.type('wa')
  await expect(menu.getByRole('option')).toHaveText([/Wait until quiet/, /^Wait/])
  await macros.keyboard.press('Enter')

  await expect(menu).toHaveCount(0)
  await expect(token(macros, 'wait_inactivity')).toHaveCount(1)
  // The cursor continues on the line after the token.
  await macros.keyboard.type('npm run build')
  await macros.getByRole('button', { name: 'Press key' }).click()
  await expect(sequence(macros)).toHaveText(['npm test', 'waits for 3s of quiet', 'npm run build', 'presses Enter'])

  await save(macros)
  await reopen(macros, 'Slash Macro')
  await expect(script(macros).first()).toHaveValue('npm test')
  await expect(token(macros, 'wait_inactivity').getByLabel('Seconds of quiet')).toHaveValue('3')
  await expect(sequence(macros)).toHaveText(['npm test', 'waits for 3s of quiet', 'npm run build', 'presses Enter'])

  // Backspace at the start of the text after a token removes the token and keeps the text.
  await script(macros).nth(1).click()
  await macros.keyboard.press('Home')
  await macros.keyboard.press('Backspace')
  await expect(token(macros, 'wait_inactivity')).toHaveCount(0)
  await expect(script(macros).first()).toHaveValue('npm test\nnpm run build')
})

// @covers macros: Macro script editor
test('a slash command stays text', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'Agent Command')
  await script(macros).first().click()
  await macros.keyboard.type('/')
  await expect(macros.getByRole('listbox', { name: 'Insert a step' })).toBeVisible()
  await macros.keyboard.type('opsx:apply')
  // Nothing matched, so the menu let go of the line and Enter is a line break.
  await expect(macros.getByRole('listbox', { name: 'Insert a step' })).toHaveCount(0)
  await macros.keyboard.press('Enter')
  await macros.keyboard.type('/w')
  await macros.keyboard.press('Escape')
  await expect(macros.getByRole('listbox', { name: 'Insert a step' })).toHaveCount(0)

  await expect(script(macros).first()).toHaveValue('/opsx:apply\n/w')
  await expect(macros.locator('.macro-token')).toHaveCount(0)
  await save(macros)
  await reopen(macros, 'Agent Command')
  await expect(script(macros).first()).toHaveValue('/opsx:apply\n/w')
})

// @covers macros: Field detection from steps
// @covers macros: Live macro preview
test('typing a placeholder adds an input', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'Placeholder Macro')
  await expect(macros.getByText('No inputs, so this macro runs straight away.')).toBeVisible()
  await expect(preview(macros).getByText('Nothing. It runs without asking anything.')).toBeVisible()

  await script(macros).first().fill('echo "Hello {{target_name}}"')
  await expect(inputRow(macros, 'target_name').getByLabel('Label for target_name')).toHaveValue('Target name')
  await expect(settingsChoice(inputRow(macros, 'target_name'), 'Type')).toHaveAttribute('data-value', 'text')
  await expect(inputRow(macros, 'target_name').getByRole('switch', { name: 'Required', exact: true })).toBeChecked()
  await expect(preview(macros).getByLabel(/Target name/)).toBeVisible()

  // Untouched, the input follows the text: remove the reference and it goes.
  await script(macros).first().fill('echo "Hello"')
  await expect(inputRow(macros, 'target_name')).toHaveCount(0)

  // The insert control drops a placeholder with its name selected.
  await script(macros).first().click()
  await macros.keyboard.press('End')
  await macros.getByRole('button', { name: '{{ input }}' }).click()
  await macros.keyboard.type('who')
  await expect(script(macros).first()).toHaveValue('echo "Hello"{{who}}')
  await expect(inputRow(macros, 'who')).toHaveCount(1)
  await expect(inputRow(macros, 'name')).toHaveCount(0)

  await save(macros)
  await reopen(macros, 'Placeholder Macro')
  await expect(inputRow(macros, 'who')).toHaveCount(1)
})

// @covers macros: Field detection from steps
test('an edited input that is no longer referenced is kept as unused', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'Unused Input Macro')
  await script(macros).first().fill('deploy {{env}}')
  await inputRow(macros, 'env').getByLabel('Label for env').fill('Environment')
  await script(macros).first().fill('deploy')

  await expect(inputRow(macros, 'env')).toHaveCount(1)
  await expect(inputRow(macros, 'env').getByText('Not used in the text any more', { exact: true })).toBeVisible()
  await save(macros)
  await reopen(macros, 'Unused Input Macro')
  await expect(inputRow(macros, 'env').getByLabel('Label for env')).toHaveValue('Environment')

  await inputRow(macros, 'env').getByRole('button', { name: 'Remove input env' }).click()
  await expect(inputRow(macros, 'env')).toHaveCount(0)
})

// @covers macros: Live macro preview
// @covers macros: Server ownership of macro execution
test('preview follows the script and the form', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)
  const terminalBefore = await mainWindow.locator('.terminal-tab-content').first().innerText()

  await newMacro(macros, 'Preview Macro')
  await script(macros).first().fill('git switch {{branch}}')
  await expect(sequence(macros).first()).toHaveText('git switch Branch')
  await expect(sequence(macros).first().locator('.macro-preview-missing')).toHaveText('Branch')

  await preview(macros).getByLabel(/Branch/).fill('main')
  await expect(sequence(macros).first()).toHaveText('git switch main')

  // A default typed in the inputs table shows wherever the form has not been touched.
  await inputRow(macros, 'branch').getByLabel('Label for branch').fill('Target branch')
  await expect(preview(macros).getByLabel(/Target branch/)).toHaveValue('main')

  await macros.getByRole('button', { name: 'Wait', exact: true }).click()
  await token(macros, 'wait_time').getByLabel('Seconds to wait').fill('{Delay}')
  await expect(sequence(macros)).toHaveText(['git switch main', 'waits {Delay}s'])
  await preview(macros).getByLabel(/Delay/).fill('2.5')
  await expect(sequence(macros).nth(1)).toHaveText('waits 2.5s')

  // The preview is drawn in the window; nothing reached the terminal.
  expect(await mainWindow.locator('.terminal-tab-content').first().innerText()).toBe(terminalBefore)
})

// @covers macros: Select option editing and validation
test('saves choice options after raw text editing', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'Eta Select Macro')
  await script(macros).first().fill(
    "This is a test message:<% if (message === 'one') { %>This is the first message<% } else { %>This is the second message<% } %>",
  )
  await chooseOption(inputRow(macros, 'message'), 'Type', 'select')

  const optionsEditor = inputRow(macros, 'message').locator('textarea')
  // Incomplete text is left exactly as typed.
  await optionsEditor.fill('First|')
  await expect(optionsEditor).toHaveValue('First|')
  await optionsEditor.fill('First|one\nSecond|two')

  await chooseOption(preview(macros), 'Message', 'two')
  await expect(sequence(macros).first()).toHaveText('This is a test message:This is the second message')

  await save(macros)
  await reopen(macros, 'Eta Select Macro')
  await expect(inputRow(macros, 'message').locator('textarea')).toHaveValue('First|one\nSecond|two')
  await expect(inputRow(macros, 'message').getByLabel('Default for message')).toHaveValue('one')
})

// @covers macros: Field detection from steps
test('saves parameterized wait steps in seconds', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'Parameterized Wait Macro')
  await macros.getByRole('button', { name: 'Wait', exact: true }).click()
  await token(macros, 'wait_time').getByLabel('Seconds to wait').fill('{Delay}')
  await expect(inputRow(macros, 'Delay')).toHaveCount(1)

  await save(macros)
  await reopen(macros, 'Parameterized Wait Macro')
  await expect(token(macros, 'wait_time').getByLabel('Seconds to wait')).toHaveValue('{Delay}')
  await expect(inputRow(macros, 'Delay')).toHaveCount(1)
})

// @covers macros: Macros save as they change
test('a script is stored when it is left, or by the save shortcut, and deleting asks', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'Waiting Script')
  await script(macros).first().click()
  await macros.keyboard.type('half a')
  await expect(saveState(macros)).toHaveText('Not saved yet')
  // Past the second after which other text saves.
  await macros.waitForTimeout(1_500)
  await expect(saveState(macros)).toHaveText('Not saved yet')
  await macros.keyboard.press('ControlOrMeta+s')
  await expect(saveState(macros)).toHaveText('Saved')
  await expect(script(macros).first()).toBeFocused()
  await macros.keyboard.type(' thought')
  await expect(saveState(macros)).toHaveText('Not saved yet')
  await macros.getByLabel('Description').click()
  await expect(saveState(macros)).toHaveText('Saved')
  await reopen(macros, 'Waiting Script')
  await expect(script(macros).first()).toHaveValue('half a thought')

  // The harness answers the confirmation: first Cancel, then Delete.
  const dialogs = createDialogController(macros)
  const questions = async () =>
    (await dialogs.getCalls()).filter((call) => call.message.startsWith('Delete Waiting Script?')).length
  await dialogs.queueConfirm(false)
  await macros.getByRole('button', { name: 'Delete…', exact: true }).click()
  await expect.poll(questions).toBe(1)
  await expect(macros.getByLabel('Macro name')).toHaveValue('Waiting Script')
  await macros.getByRole('button', { name: 'Delete…', exact: true }).click()
  await expect.poll(questions).toBe(2)
  await expect(libraryItem(macros, 'Update OS')).toHaveCount(1)
  await expect(libraryItem(macros, 'Waiting Script')).toHaveCount(0)
  await expect(saveState(macros)).toHaveText('Saved')
  await macros.reload()
  await expect(libraryItem(macros, 'Update OS')).toHaveCount(1)
  await expect(libraryItem(macros, 'Waiting Script')).toHaveCount(0)
})

// @covers macros: Select option editing and validation
// @covers macros: A macro that cannot be saved keeps its edits
test('a macro that cannot be saved says why, and others still save', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'Broken Choice')
  await script(macros).first().fill('deploy {{env}}')
  await chooseOption(inputRow(macros, 'env'), 'Type', 'select')

  await expect(macros.getByRole('alert')).toContainText('"Broken Choice: Env" needs at least one choice.')
  await expect(saveState(macros)).toHaveText('Not saved')
  await expect(macros.getByRole('button', { name: 'Try again' })).toHaveCount(0)
  await expect(script(macros).first()).toHaveValue('deploy {{env}}')

  // Another macro is stored all the same, and the list marks the one that is not.
  await backToList(macros)
  await expect(libraryItem(macros, 'Broken Choice').locator('.macro-nav-item-unsaved')).toBeVisible()
  await libraryItem(macros, 'Update OS').getByRole('button').click()
  await macros.getByLabel('Description').fill('Saved beside it.')
  await backToList(macros)
  await expect(macros.locator('.macro-nav-item-unsaved')).toHaveCount(1)

  await libraryItem(macros, 'Broken Choice').getByRole('button').click()
  await inputRow(macros, 'env').locator('textarea').fill('Staging|staging\nProduction|prod')
  await save(macros)
  await expect(macros.getByRole('alert')).toHaveCount(0)

  await reopen(macros, 'Broken Choice')
  await expect(inputRow(macros, 'env').locator('textarea')).toHaveValue('Staging|staging\nProduction|prod')
  await backToList(macros)
  await libraryItem(macros, 'Update OS').getByRole('button').click()
  await expect(macros.getByLabel('Description')).toHaveValue('Saved beside it.')
})

// @covers macros: Macro categories
test('creates, renames and removes a category', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await macros.getByRole('button', { name: 'New category' }).click()
  await macros.getByLabel('Category name').fill('Release')
  await macros.getByLabel('Category name').press('Enter')
  await expect(categoryHeader(macros, 'Release')).toBeVisible()
  await expect(macros.locator('[data-macro-category="Release"]').getByText('Empty. Drag a macro here.')).toBeVisible()

  // Add a macro to it from the category, then rename the category under it.
  await libraryCategoryMenu(macros, 'Release', 'New macro')
  await macros.getByLabel('Macro name').fill('Tag a release')
  await expect(settingsChoice(macros, 'Category')).toHaveAttribute('data-value', 'Release')

  await backToList(macros)
  await libraryCategoryMenu(macros, 'Release', 'Rename')
  await macros.getByLabel('Category name').fill('Shipping')
  await macros.getByLabel('Category name').press('Enter')
  await expect(macros.locator('[data-macro-category="Shipping"] .macro-nav-item')).toHaveText(['Tag a release'])
  await libraryItem(macros, 'Tag a release').getByRole('button').click()
  await expect(settingsChoice(macros, 'Category')).toHaveAttribute('data-value', 'Shipping')

  await save(macros)
  await macros.reload()
  await expect(macros.locator('[data-macro-category="Shipping"] .macro-nav-item')).toHaveText(['Tag a release'])

  // Removing a category keeps its macros, without a category.
  await libraryCategoryMenu(macros, 'Shipping', 'Remove category')
  await expect(categoryHeader(macros, 'Shipping')).toHaveCount(0)
  await expect(macros.locator('[data-macro-category=""] .macro-nav-item', { hasText: 'Tag a release' })).toHaveCount(1)
})

test('assigns a macro from the editor', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await libraryItem(macros, 'Update OS').getByRole('button').click()
  await chooseOption(macros, 'Category', 'New category…')
  await macros.getByLabel('Category name').fill('Maintenance')
  await macros.getByLabel('Category name').press('Enter')

  await backToList(macros)
  await expect(macros.locator('[data-macro-category="Maintenance"] .macro-nav-item')).toHaveText(['Update OS'])
  await libraryItem(macros, 'Update OS').getByRole('button').click()
  await expect(settingsChoice(macros, 'Category')).toHaveAttribute('data-value', 'Maintenance')

  await save(macros)
  await reopen(macros, 'Update OS')
  await expect(settingsChoice(macros, 'Category')).toHaveAttribute('data-value', 'Maintenance')

  await chooseOption(macros, 'Category', 'No category')
  await backToList(macros)
  await expect(macros.locator('[data-macro-category="Maintenance"]').getByText('Empty. Drag a macro here.')).toBeVisible()
})

test('drags a macro into a category and before another macro', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await macros.getByRole('button', { name: 'New category' }).click()
  await macros.getByLabel('Category name').fill('Agents')
  await macros.getByLabel('Category name').press('Enter')

  await dragAndDrop(
    macros,
    libraryItem(macros, 'Create a pull request'),
    categoryHeader(macros, 'Agents'),
    categoryHeader(macros, 'Agents'),
    MACRO_DROP,
  )
  await expect(macros.locator('[data-macro-category="Agents"] .macro-nav-item')).toHaveText(['Create a pull request'])

  // Dropped on a macro, it lands just before that macro and joins its category.
  await dragAndDrop(
    macros,
    libraryItem(macros, 'Say hello to person'),
    libraryItem(macros, 'Create a pull request'),
    libraryItem(macros, 'Create a pull request'),
    ITEM_DROP,
  )
  await expect(macros.locator('[data-macro-category="Agents"] .macro-nav-item')).toHaveText([
    'Say hello to person',
    'Create a pull request',
  ])

  // Alt+Arrow reorders within the category from the keyboard.
  await libraryItem(macros, 'Say hello to person').getByRole('button').focus()
  await macros.keyboard.press('Alt+ArrowDown')
  await expect(macros.locator('[data-macro-category="Agents"] .macro-nav-item')).toHaveText([
    'Create a pull request',
    'Say hello to person',
  ])

  await save(macros)
  await macros.reload()
  await expect(macros.locator('[data-macro-category="Agents"] .macro-nav-item')).toHaveText([
    'Create a pull request',
    'Say hello to person',
  ])
})

test('an empty category survives reopening the window', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await macros.getByRole('button', { name: 'New category' }).click()
  await macros.getByLabel('Category name').fill('Later')
  await macros.getByLabel('Category name').press('Enter')
  await expect(saveState(macros)).toHaveText('Saved')
  await save(macros)

  await macros.reload()
  await expect(categoryHeader(macros, 'Later')).toBeVisible()
  await expect(macros.locator('[data-macro-category="Later"] .macro-nav-item')).toHaveCount(0)
})

/** A library with three categories, as an older library with shared name prefixes opens. */
const categorised = test.extend({
  userDataDir: async ({ userDataDir }, use) => {
    const macro = (id: string, title: string) => ({
      id,
      title,
      description: '',
      fields: [],
      steps: [{ id: `${id}-step`, type: 'type', content: `echo ${title}` }],
    })
    await writeFile(
      path.join(userDataDir, 'server-macros.v1.json'),
      JSON.stringify({
        schemaVersion: 1,
        revision: 1,
        cursor: '1',
        macros: [
          macro('pr-create', 'pr:create'),
          macro('pr-green', 'pr:green'),
          macro('action-integrate', 'action:integrate'),
          macro('action-watch', 'action:watch'),
          macro('spec-create', 'spec:create'),
          macro('spec-apply', 'spec:apply'),
          macro('say', 'Say thing'),
        ],
      }),
    )
    await use(userDataDir)
  },
})

const categoryOrder = (page: Page) =>
  page.locator('.macro-library-group').evaluateAll((groups) => groups.map((group) => group.getAttribute('data-macro-category')))

// @covers macros: Macros window library
categorised('hovering a category shows its actions without moving anything', { tag: OWN_APP }, async ({ appHarness, mainWindow }, testInfo) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)
  await expect(categoryHeader(macros, 'pr')).toBeVisible()

  const positions = () =>
    macros.locator('.macro-library-category, .macro-nav-item').evaluateAll((rows) =>
      rows.map((row) => {
        const bounds = row.getBoundingClientRect()
        return [Math.round(bounds.top * 100) / 100, Math.round(bounds.height * 100) / 100]
      }),
    )

  await macros.mouse.move(700, 500)
  const atRest = await positions()
  await macros.screenshot({ path: testInfo.outputPath('library-at-rest.png') })
  await expect(libraryCategoryMore(macros, 'pr')).toBeHidden()

  for (const category of ['pr', 'action', 'spec']) {
    await categoryHeader(macros, category).hover()
    await expect(libraryCategoryMore(macros, category)).toBeVisible()
    await expect(macros.getByRole('button', { name: `Reorder category ${category}` })).toBeVisible()
    // Every header and every macro is exactly where it was, at exactly the size it was.
    expect(await positions()).toEqual(atRest)
  }
  await categoryHeader(macros, 'pr').hover()
  await macros.screenshot({ path: testInfo.outputPath('library-hovering-pr.png') })

  // The count stays beside More, which has its place kept; "No category" has neither handle nor More.
  await expect(categoryHeader(macros, 'pr').locator('.macro-library-category-count')).toBeVisible()
  await expect(categoryHeader(macros, 'action').locator('.macro-library-category-count')).toBeVisible()
  await expect(macros.getByRole('button', { name: /category No category|^No category category$/ })).toHaveCount(0)
  await expect(macros.locator('[data-macro-category=""] .macro-library-category').getByRole('button')).toHaveCount(0)

  // Renaming in place keeps the row the same height too.
  await libraryCategoryMenu(macros, 'pr', 'Rename')
  await expect(macros.getByLabel('Category name')).toBeVisible()
  expect(await positions()).toEqual(atRest)
  await macros.screenshot({ path: testInfo.outputPath('library-renaming-pr.png') })
  await macros.getByLabel('Category name').press('Escape')
})

// @covers macros: Macro categories
categorised('reorders categories by dragging, and the Command bar follows that order', { tag: OWN_APP }, async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)
  await expect(categoryHeader(macros, 'spec')).toBeVisible()
  expect(await categoryOrder(macros)).toEqual(['pr', 'action', 'spec', ''])

  // Dropped on the top half of a category, it lands above it.
  await dragAndDrop(
    macros,
    categoryHeader(macros, 'spec'),
    categoryHeader(macros, 'pr'),
    macros.locator('[data-macro-category="pr"]'),
    GROUP_DROP_BEFORE,
    { x: 60, y: 4 },
  )
  await expect.poll(() => categoryOrder(macros)).toEqual(['spec', 'pr', 'action', ''])
  await expect(saveState(macros)).toHaveText('Saved')

  // Dropped on the bottom half of a category's group, it lands below it.
  const actionGroup = macros.locator('[data-macro-category="action"]')
  const actionHeight = (await actionGroup.boundingBox())?.height ?? 0
  await dragAndDrop(macros, categoryHeader(macros, 'spec'), actionGroup, actionGroup, GROUP_DROP_AFTER, {
    x: 60,
    y: actionHeight - 4,
  })
  await expect.poll(() => categoryOrder(macros)).toEqual(['pr', 'action', 'spec', ''])

  // Dropped on the macros without a category, it becomes the last category; they stay last.
  const uncategorised = macros.locator('[data-macro-category=""]')
  await dragAndDrop(macros, categoryHeader(macros, 'pr'), uncategorised, uncategorised, GROUP_DROP_BEFORE)
  await expect.poll(() => categoryOrder(macros)).toEqual(['action', 'spec', 'pr', ''])

  // The handle reorders from the keyboard.
  await macros.getByRole('button', { name: 'Reorder category pr' }).focus()
  await macros.keyboard.press('Alt+ArrowUp')
  expect(await categoryOrder(macros)).toEqual(['action', 'pr', 'spec', ''])
  await expect(macros.getByRole('button', { name: 'Reorder category pr' })).toBeFocused()

  // A macro still moves between categories; dragging a category did not take that over.
  await dragAndDrop(
    macros,
    libraryItem(macros, 'Say thing'),
    categoryHeader(macros, 'spec'),
    categoryHeader(macros, 'spec'),
    MACRO_DROP,
  )
  await expect(macros.locator('[data-macro-category="spec"] .macro-nav-item')).toHaveText(['spec:create', 'spec:apply', 'Say thing'])

  await save(macros)
  await macros.reload()
  await expect.poll(() => categoryOrder(macros)).toEqual(['action', 'pr', 'spec'])

  // The Command Bar lists the categories in the same order.
  await appHarness.openMacroLauncher(mainWindow)
  const launcher = mainWindow.getByRole('dialog', { name: 'Command bar' })
  const groups = () =>
    launcher.locator('[data-terminay-command-bar-group]').evaluateAll((sections) =>
      sections.map((section) => section.getAttribute('data-terminay-command-bar-group')),
    )
  await expect.poll(async () => (await groups()).filter((group) => ['action', 'pr', 'spec'].includes(group ?? ''))).toEqual(['action', 'pr', 'spec'])
  await expect(launcher.locator('[data-terminay-command-bar-group="spec"] .macro-launcher-item')).toHaveText([/spec:create/, /spec:apply/, /Say thing/])
})

// @covers macros: Macros window library
test('the library filter matches names, categories and script text', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await macros.getByLabel('Filter macros').fill('apt-get upgrade')
  await expect(macros.locator('.macro-nav-item')).toHaveText(['Update OS'])
  await macros.getByLabel('Filter macros').fill('nothing matches this')
  await expect(macros.locator('.macro-nav-item')).toHaveCount(0)
  await expect(macros.getByText('No macro matches')).toBeVisible()
  await macros.getByLabel('Filter macros').fill('')
  await expect(macros.locator('.macro-nav-item')).toHaveCount(3)
})

// @covers macros: File field input methods
test('a file field takes a typed path, a pasted file URL, and a dropped path', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await newMacro(macros, 'File Macro')
  await script(macros).first().fill('cat {{file}}')
  await chooseOption(inputRow(macros, 'file'), 'Type', 'file')
  const field = preview(macros).getByLabel(/File/)

  await field.fill('/tmp/typed.txt')
  await expect(sequence(macros).first()).toHaveText('cat /tmp/typed.txt')

  await deliver(field, 'paste', { 'text/plain': 'file:///Users/sam/notes%20a.md' })
  await expect(field).toHaveValue('/Users/sam/notes a.md')
  await expect(sequence(macros).first()).toHaveText('cat /Users/sam/notes a.md')

  await deliver(field, 'drop', { 'terminay/path': '/work/dropped file.md' })
  await expect(field).toHaveValue('/work/dropped file.md')

  // The run form's field accepts the same.
  await save(macros)
  await appHarness.openMacroLauncher(mainWindow)
  await mainWindow.getByRole('button', { name: 'File Macro' }).click()
  const runField = mainWindow.locator('.macro-file-field input')
  await deliver(runField, 'paste', { 'text/plain': 'file:///Users/sam/notes%20a.md' })
  await expect(runField).toHaveValue('/Users/sam/notes a.md')
  await deliver(runField, 'drop', { 'text/uri-list': 'file:///tmp/from%20drop.txt' })
  await expect(runField).toHaveValue('/tmp/from drop.txt')
  await runField.fill('/tmp/typed.txt')
  await expect(runField).toHaveValue('/tmp/typed.txt')
})

/**
 * A library written before categories existed: two macros share a name prefix,
 * and one still holds a step Terminay does not execute.
 */
const stored = test.extend({
  userDataDir: async ({ userDataDir }, use) => {
    const step = (id: string, content: string) => ({ id, type: 'type', content })
    await writeFile(
      path.join(userDataDir, 'server-macros.v1.json'),
      JSON.stringify({
        schemaVersion: 1,
        revision: 3,
        cursor: '3',
        macros: [
          { id: 'pr-create', title: 'pr:create', description: '', fields: [], steps: [step('a', 'Create a pull request.')] },
          { id: 'say', title: 'Say thing', description: '', fields: [], steps: [step('b', 'echo hi')] },
          { id: 'pr-green', title: 'pr:green', description: '', fields: [], steps: [step('c', 'Get the pull request green.')] },
          {
            id: 'sudo-deploy',
            title: 'Sudo deploy',
            description: '',
            fields: [],
            steps: [
              step('d', 'sudo deploy'),
              { id: 'e', type: 'key', key: 'Enter' },
              { id: 'f', type: 'secret', secretId: 'deploy-password' },
              { id: 'g', type: 'key', key: 'Enter' },
            ],
          },
        ],
      }),
    )
    await use(userDataDir)
  },
})

// @covers macros: Unsupported steps are preserved and never run
stored('a macro with an unsupported step is shown, cannot run, and runs once the step is removed', { tag: OWN_APP }, async ({ appHarness, mainWindow }) => {
  // The library loaded, and launching the macro is refused by name before anything is typed.
  await appHarness.openMacroLauncher(mainWindow)
  await mainWindow.getByRole('button', { name: 'Sudo deploy' }).click()
  await expect(mainWindow.locator('.error-banner__message')).toContainText('"Sudo deploy" contains a step Terminay cannot run')
  await expect(mainWindow.getByLabel(/Show macro queue/)).toHaveCount(0)

  const macros = await appHarness.openMacrosSettings(mainWindow)
  await libraryItem(macros, 'Sudo deploy').getByRole('button').click()
  await expect(token(macros, 'unsupported')).toHaveText(/This step \(secret\) cannot run\. Remove it to use the macro\./)
  await expect(preview(macros).getByRole('status')).toContainText('will not run until the step marked as unable to run is removed')
  await expect(macros.getByText('deploy-password')).toHaveCount(0)

  await token(macros, 'unsupported').getByRole('button', { name: 'Remove step' }).click()
  await expect(token(macros, 'unsupported')).toHaveCount(0)
  await save(macros)

  await appHarness.openMacroLauncher(mainWindow)
  await mainWindow.getByRole('button', { name: 'Sudo deploy' }).click()
  await expect(mainWindow.getByLabel(/Show macro queue \(1\)/)).toBeVisible()
})

// @covers macros: Command Bar groups macros by category
stored('the Command bar groups macros by category', { tag: OWN_APP }, async ({ appHarness, mainWindow }) => {
  // A shared name prefix became a category when the older library was read.
  await appHarness.openMacroLauncher(mainWindow)
  const launcher = mainWindow.getByRole('dialog', { name: 'Command bar' })
  const groupOf = (title: string) =>
    launcher.locator('[data-terminay-command-bar-group]', { has: mainWindow.getByRole('button', { name: title }) })

  await expect(groupOf('pr:create')).toHaveAttribute('data-terminay-command-bar-group', 'pr')
  await expect(groupOf('pr:green')).toHaveAttribute('data-terminay-command-bar-group', 'pr')
  await expect(groupOf('Say thing')).toHaveAttribute('data-terminay-command-bar-group', 'Macros')
  const headings = await launcher.locator('[data-terminay-command-bar-group]').evaluateAll((groups) =>
    groups.map((group) => group.getAttribute('data-terminay-command-bar-group')),
  )
  expect(headings.indexOf('pr')).toBeLessThan(headings.indexOf('Macros'))

  // While searching, a category with no match is not shown.
  await launcher.locator('.macro-launcher-input').fill('say thing')
  await expect(launcher.locator('[data-terminay-command-bar-group="pr"]')).toHaveCount(0)
  await expect(launcher.locator('[data-terminay-command-bar-group="Macros"]')).toHaveCount(1)
})

/** A macro that asks for one value of every kind before it runs. */
const parameterised = test.extend({
  userDataDir: async ({ userDataDir }, use) => {
    const field = (name: string, label: string, type: string, extra: Record<string, unknown> = {}) => ({
      id: `field-${name}`,
      name,
      label,
      type,
      required: false,
      description: '',
      placeholder: '',
      defaultValue: '',
      options: [],
      ...extra,
    })
    await writeFile(
      path.join(userDataDir, 'server-macros.v1.json'),
      JSON.stringify({
        schemaVersion: 1,
        revision: 3,
        cursor: '3',
        macros: [
          {
            id: 'deploy',
            title: 'Deploy service',
            description: 'Types the deploy command for one service.',
            fields: [
              field('service', 'Service', 'text', { required: true, placeholder: 'api', description: 'The service to deploy.' }),
              field('environment', 'Environment', 'select', {
                defaultValue: 'staging',
                options: [
                  { label: 'Staging', value: 'staging' },
                  { label: 'Production', value: 'production' },
                ],
              }),
              field('replicas', 'Replicas', 'number', { defaultValue: 2 }),
              field('dry', 'Dry run', 'checkbox', { defaultValue: false, description: 'Print the plan without applying it.' }),
              field('notes', 'Notes', 'textarea'),
              field('manifest', 'Manifest', 'file'),
            ],
            steps: [
              {
                id: 'a',
                type: 'type',
                content: 'deploy {{service}} to {{environment}} x{{replicas}} dry={{dry}} {{manifest}} # {{notes}}',
              },
            ],
          },
        ],
      }),
    )
    await use(userDataDir)
  },
})

// @covers macros: Macro composition and launch flow
// @covers macros: Macro field types and modal behaviour
parameterised('a macro with inputs asks for them in one dialog of shared fields', { tag: OWN_APP }, async ({ appHarness, mainWindow }, testInfo) => {
  await appHarness.openMacroLauncher(mainWindow)
  await mainWindow.getByRole('button', { name: 'Deploy service' }).click()

  const dialog = mainWindow.getByRole('dialog', { name: 'Deploy service' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Types the deploy command for one service.')

  // Every input is one of the design system's fields, in one card, and the first has focus.
  const card = dialog.locator('.tds-card')
  await expect(card).toHaveCount(1)
  const service = dialog.getByRole('textbox', { name: 'Service' })
  await expect(service).toBeFocused()
  await expect(service).toHaveClass(/tds-input/)
  const environment = dialog.getByRole('combobox', { name: 'Environment' })
  await expect(environment).toHaveAttribute('data-value', 'staging')
  const replicas = dialog.getByRole('spinbutton', { name: 'Replicas' })
  await expect(replicas).toHaveValue('2')
  const dry = dialog.getByRole('switch', { name: 'Dry run' })
  await expect(dry).toHaveAttribute('aria-checked', 'false')
  await expect(dialog.getByRole('textbox', { name: 'Notes' })).toHaveClass(/tds-input/)
  await expect(dialog.getByRole('textbox', { name: 'Manifest' })).toHaveClass(/tds-input/)
  await expect(dialog.locator('select, input[type="checkbox"]')).toHaveCount(0)

  // The dialog ends on its action: Cancel, then Type macro, ending where the fields end (rule 30).
  // Focus stays on the first field.
  await expect(dialog.locator('.tds-dialog-actions button')).toHaveText(['Cancel', 'Type macro'])
  const action = await dialog.getByRole('button', { name: 'Type macro' }).boundingBox()
  const field = await service.boundingBox()
  expect(Math.abs(action!.x + action!.width - (field!.x + field!.width))).toBeLessThanOrEqual(1)
  await expect(service).toBeFocused()
  await dialog.getByRole('button', { name: 'Type macro' }).scrollIntoViewIfNeeded()
  const shotPath = testInfo.outputPath('screenshots', 'macro-dialog.png')
  await mainWindow.screenshot({ path: shotPath })
  await testInfo.attach('macro-dialog', { path: shotPath, contentType: 'image/png' })
  await service.focus()

  // A required input left empty is said under its field, which takes focus; nothing runs.
  await service.blur()
  await dialog.getByRole('button', { name: 'Type macro' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Enter a value to run this macro.')
  await expect(service).toBeFocused()
  // The focused field is shown with its label: nothing stops under the title bar.
  const titleBar = await dialog.locator('.project-edit-modal-titlebar').boundingBox()
  const label = await dialog.locator('label', { hasText: 'Service' }).boundingBox()
  expect(label!.y).toBeGreaterThanOrEqual(titleBar!.y + titleBar!.height)
  await expect(mainWindow.getByLabel(/Show macro queue/)).toHaveCount(0)

  await service.fill('api')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await environment.click()
  await mainWindow.getByRole('option', { name: 'Production' }).click()
  await expect(environment).toHaveAttribute('data-value', 'production')
  await replicas.fill('3')
  await dry.click()
  await expect(dry).toHaveAttribute('aria-checked', 'true')
  await dialog.getByRole('textbox', { name: 'Notes' }).fill('first run')

  // The preview follows the values.
  await expect(dialog.locator('.macro-parameter-preview')).toContainText('deploy api to production x3')
  await expect(dialog.locator('.macro-parameter-preview')).toContainText('# first run')

  await dialog.getByRole('button', { name: 'Type macro' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(mainWindow.getByLabel(/Show macro queue \(1\)/)).toBeVisible()
})

// @covers macros: Macro run queue
test('clears finished macro runs from the queue', async ({ appHarness, mainWindow }) => {
  await appHarness.openMacroLauncher(mainWindow)
  await mainWindow.getByRole('button', { name: 'Create a pull request' }).click()

  const macroQueueTrigger = mainWindow.getByLabel('Show macro queue (1)')
  await expect(macroQueueTrigger).toBeVisible()
  await macroQueueTrigger.click()

  const macroQueue = mainWindow.getByRole('menu', { name: 'Macro queue' })
  await expect(macroQueue).toBeVisible()
  await macroQueue.locator('.terminal-tab-macro-popover__clear').click()

  await expect(mainWindow.getByLabel(/Show macro queue \(\d+\)/)).toHaveCount(0)
})

/** A macro that types three prompts, each followed by Enter and a wait for the terminal to go quiet. */
const threePrompts = test.extend({
  userDataDir: async ({ userDataDir }, use) => {
    const steps = ['one', 'two', 'three'].flatMap((word) => [
      { id: `type-${word}`, type: 'type', content: `echo ${word}` },
      { id: `enter-${word}`, type: 'key', key: 'Enter' },
      { id: `idle-${word}`, type: 'wait_inactivity', durationSeconds: '3' },
    ])
    await writeFile(
      path.join(userDataDir, 'server-macros.v1.json'),
      JSON.stringify({
        schemaVersion: 2,
        revision: 1,
        cursor: '1',
        categories: [],
        macros: [{ id: 'three-prompts', title: 'Three prompts', description: '', category: '', fields: [], steps }],
      }),
    )
    await use(userDataDir)
  },
})

// @covers macros: Macro run queue
threePrompts('the open macro queue follows a running macro from step to step', { tag: OWN_APP }, async ({ appHarness, mainWindow }) => {
  await appHarness.openMacroLauncher(mainWindow)
  await mainWindow.getByRole('button', { name: 'Three prompts' }).click()

  await mainWindow.getByLabel('Show macro queue (1)').click()
  const macroQueue = mainWindow.getByRole('menu', { name: 'Macro queue' })
  await expect(macroQueue).toBeVisible()
  const titles = macroQueue.locator('.terminal-tab-macro-step__title')
  const runningIndex = () =>
    titles.evaluateAll((rows) => rows.findIndex((row) => row.classList.contains('terminal-tab-macro-step__title--running')))

  // Parked on each wait in turn, without the queue being closed and reopened.
  await expect.poll(runningIndex, { intervals: [100] }).toBe(2)
  await expect(macroQueue.locator('.terminal-tab-macro-run__status')).toHaveText('running')
  await expect(titles.nth(0)).toHaveClass(/--completed/)
  await expect(titles.nth(3)).toHaveClass(/--pending/)
  await expect.poll(runningIndex, { intervals: [100] }).toBe(5)
  await expect(titles.nth(4)).toHaveClass(/--completed/)
  await expect.poll(runningIndex, { intervals: [100] }).toBe(8)
  await expect(macroQueue.locator('.terminal-tab-macro-run__status')).toHaveText('completed', { timeout: 10_000 })
})

test('does not expose a host-local file search authority', async ({ createWorkspace, mainWindow }) => {
  const workspace = await createWorkspace({
    name: 'macro-files',
    seed: {
      directories: ['d1', 'd2', 'nested'],
      files: {
        'd1/alpha.md': 'alpha',
        'd2/beta.md': 'beta',
        'nested/inner.md': 'inner',
      },
    },
  })
	await setProjectRoot(mainWindow, workspace.rootDir)
	await expect.poll(() => mainWindow.evaluate(() => 'terminayFileExplorerHost' in window)).toBe(false)
})

const navItem = settingsCategory

test('keeps a macro that cannot be saved while another category is shown', async ({ appHarness, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)

  await libraryItem(macros, 'Update OS').getByRole('button').click()
  await macros.getByLabel('Macro name').fill('')
  await macros.getByLabel('Description').fill('Kept without a name.')

  await navItem(macros, 'Interaction').click()
  await expect(settingsPageTitle(macros)).toHaveText('Interaction')
  await expect(macros.getByLabel('Macro name')).toHaveCount(0)

  // Back at Macros the list shows, still marking the macro and saying why.
  await navItem(macros, 'Macros').click()
  await expect(libraryItem(macros, 'Untitled').locator('.macro-nav-item-unsaved')).toBeVisible()
  await expect(saveState(macros)).toHaveText('Not saved')
  await expect(macros.getByRole('alert')).toContainText('A macro needs a name.')
  await libraryItem(macros, 'Untitled').getByRole('button').click()
  await expect(macros.getByLabel('Description')).toHaveValue('Kept without a name.')
  await macros.getByLabel('Macro name').fill('Named again')
  await save(macros)
})

test('opens Settings at a given macro', async ({ appHarness, mainWindow }) => {
  const settings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'macros', itemId: 'say-hello' })

  await expect(navItem(settings, 'Macros')).toHaveAttribute('aria-current', 'true')
  await expect(settings.getByLabel('Macro name')).toHaveValue('Say hello to person')
  await expect(settings.locator('.settings-detail-title')).toHaveText('Say hello to person')
})

// @covers settings-shortcuts-and-desktop-integration: Auxiliary windows fit their display and close by shortcut
test('closing Settings saves what is waiting, and asks only about what cannot be saved', async ({ appHarness, electronApp, mainWindow }) => {
  let macros = await appHarness.openMacrosSettings(mainWindow)
  // The native confirmation below answers the unload; Playwright must not.
  macros.on('dialog', () => {})

  // Answer the native confirmation without showing it.
  const answerNext = (choice: number) =>
    electronApp.evaluate(({ dialog }, answer) => {
      const record = globalThis as unknown as { __settingsLeavePrompts?: string[] }
      record.__settingsLeavePrompts ??= []
      dialog.showMessageBoxSync = ((...args: unknown[]) => {
        const options = args.find((arg) => typeof arg === 'object' && arg !== null && 'message' in arg) as
          | { message: string }
          | undefined
        record.__settingsLeavePrompts?.push(options?.message ?? '')
        return answer
      }) as typeof dialog.showMessageBoxSync
    }, choice)
  const closeSettings = () =>
    electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((window) => window.webContents.getURL().includes('auxiliary=settings'))
        ?.close()
    })
  const prompts = () =>
    electronApp.evaluate(() => (globalThis as unknown as { __settingsLeavePrompts?: string[] }).__settingsLeavePrompts ?? [])

  // Closed straight after typing a script, which had not been left.
  await answerNext(1)
  await newMacro(macros, 'Closed While Typing')
  await script(macros).first().fill('typed and closed')
  const savedClose = macros.waitForEvent('close')
  await closeSettings()
  await savedClose
  expect(await prompts()).toEqual([])
  macros = await appHarness.openMacrosSettings(mainWindow)
  macros.on('dialog', () => {})
  await libraryItem(macros, 'Closed While Typing').getByRole('button').click()
  await expect(script(macros).first()).toHaveValue('typed and closed')

  // A macro with no name cannot be saved: first keep editing, then discard.
  await macros.getByLabel('Macro name').fill('')
  await closeSettings()
  await expect.poll(prompts).toEqual([NOT_SAVED_PROMPT])
  await expect(macros.getByLabel('Macro name')).toHaveValue('')
  expect(macros.isClosed()).toBe(false)

  await answerNext(0)
  const closed = macros.waitForEvent('close')
  await closeSettings()
  await closed
  await expect.poll(prompts).toEqual([NOT_SAVED_PROMPT, NOT_SAVED_PROMPT])

  // The stored macro kept its name.
  const reopened = await appHarness.openMacrosSettings(mainWindow)
  await expect(libraryItem(reopened, 'Closed While Typing')).toHaveCount(1)
})

// @covers settings-shortcuts-and-desktop-integration: Quitting resolves unsaved Settings edits before shutdown
test('a quit stores what is waiting without a question', async ({ appHarness, electronApp, mainWindow, userDataDir }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)
  macros.on('dialog', () => {})
  await electronApp.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = (() => {
      console.error('[quit-leave-prompt]')
      return 1
    }) as typeof dialog.showMessageBoxSync
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox
  })
  let stderr = ''
  electronApp.process().stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString()
  })
  await newMacro(macros, 'Stored By Quit')
  await script(macros).first().fill('typed and quit')
  const exited = new Promise<number | null>((resolve) => electronApp.process().once('exit', (code) => resolve(code)))
  await electronApp.evaluate(({ app }) => app.quit())
  expect(await exited, stderr.split('\n').slice(-40).join('\n')).toBe(0)
  expect(stderr).not.toContain('[quit-leave-prompt]')
  // The server wrote it before it was shut down.
  const files = (await readdir(userDataDir, { recursive: true, withFileTypes: true })).filter(
    (entry) => entry.isFile() && /macro/iu.test(entry.name),
  )
  const contents = await Promise.all(files.map((entry) => readFile(path.join(entry.parentPath, entry.name), 'utf8')))
  expect(contents.some((text) => text.includes('typed and quit'))).toBe(true)
})

// @covers settings-shortcuts-and-desktop-integration: Keep Editing cancels the quit
test('Keep Editing on quit cancels the quit before anything shuts down (#1037)', async ({ appHarness, electronApp, mainWindow }) => {
  const macros = await appHarness.openMacrosSettings(mainWindow)
  // The native confirmation below answers the unload; Playwright must not.
  macros.on('dialog', () => {})
  await newMacro(macros, 'Kept Through Quit')
  await save(macros)
  await macros.getByLabel('Macro name').fill('')

  // Answer the unsaved-edits question with Keep Editing, and any
  // running-terminals question with Quit, so only Settings can stop the quit.
  await electronApp.evaluate(({ dialog }) => {
    const record = globalThis as unknown as { __quitLeavePrompts?: string[] }
    record.__quitLeavePrompts = []
    dialog.showMessageBoxSync = ((...args: unknown[]) => {
      const options = args.find((arg) => typeof arg === 'object' && arg !== null && 'message' in arg) as
        | { message: string }
        | undefined
      record.__quitLeavePrompts?.push(options?.message ?? '')
      return 1
    }) as typeof dialog.showMessageBoxSync
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox
  })
  const prompts = () =>
    electronApp.evaluate(() => (globalThis as unknown as { __quitLeavePrompts?: string[] }).__quitLeavePrompts ?? [])

  await electronApp.evaluate(({ app }) => app.quit())
  await expect.poll(prompts).toEqual([NOT_SAVED_PROMPT])

  // Nothing was shut down or closed: the edits still save to the running
  // server, and the project window stays open.
  expect(macros.isClosed()).toBe(false)
  await expect(macros.getByLabel('Macro name')).toHaveValue('')
  await macros.getByLabel('Macro name').fill('Put Right After Quit')
  await save(macros)
  await reopen(macros, 'Put Right After Quit')
  expect(mainWindow.isClosed()).toBe(false)

  // The quit was forgotten: a later one asks again and, with the edits
  // discarded, quits.
  await macros.getByLabel('Macro name').fill('')
  await electronApp.evaluate(({ dialog }) => {
    const record = globalThis as unknown as { __quitLeavePrompts?: string[] }
    dialog.showMessageBoxSync = ((...args: unknown[]) => {
      const options = args.find((arg) => typeof arg === 'object' && arg !== null && 'message' in arg) as
        | { message: string }
        | undefined
      record.__quitLeavePrompts?.push(options?.message ?? '')
      // Report the second question on stderr: the app is gone by the time it
      // could be read back.
      console.error(`[quit-leave-prompt] ${options?.message ?? ''}`)
      return 0
    }) as typeof dialog.showMessageBoxSync
  })
  let stderr = ''
  electronApp.process().stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString()
  })
  // The signal is kept too: an exit by signal has no code, and says why.
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    electronApp.process().once('exit', (code, signal) => resolve({ code, signal })),
  )
  await electronApp.evaluate(({ app }) => app.quit())
  expect(await exited, stderr.split('\n').slice(-40).join('\n')).toEqual({ code: 0, signal: null })
  expect(stderr).toContain(`[quit-leave-prompt] ${NOT_SAVED_PROMPT}`)
})
