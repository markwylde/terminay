import { keepReviewImages, reviewImage, saveReviewImage } from './support/review-images';
import { mkdir, readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { BROWSER_WORKSPACE, test as browserTest } from './support/browser-workspace';
import { chooseOption, recordShortcut, settingsSwitch, shortcutRow } from './support/settings'
import { openMacroLauncher, sendAppCommand } from './support/app'
import {
  closeFrontHomeTab,
  expectHomeSection,
  frontHomeTab,
  homeTabChip,
  homeTabChips,
} from './support/home-tabs'
import { contextMenuItem } from './support/ui'
import { TerminalRecordingService } from '../electron/recording/service'
import { RecordingService } from '../packages/server-core/src/recordingService/service.ts'
import {
  defaultTerminalSettings,
  normalizeTerminalSettings,
  resolveTerminalTheme,
  TAB_THEME_HUE_COLOR_VALUE,
} from '../src/terminalSettings'
import type { TerminalSettings } from '../src/types/settings'

async function readTextEventually(filePath: string): Promise<string> {
  const deadline = Date.now() + 5_000
  let lastError: unknown

  while (Date.now() < deadline) {
    try {
      const fileStats = await stat(filePath)
      if (fileStats.size > 0) {
        return await readFile(filePath, 'utf8')
      }
    } catch (error) {
      lastError = error
    }

    await new Promise((resolve) => setTimeout(resolve, 50))
  }

  throw lastError instanceof Error ? lastError : new Error(`Timed out waiting for ${filePath}`)
}

async function findRecordingFiles(root: string, recordingId: string): Promise<{ cast: string; metadata: string }> {
  const deadline = Date.now() + 5_000
  while (Date.now() < deadline) {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const base = path.join(root, entry.name, recordingId)
      try {
        await stat(`${base}.cast`)
        return { cast: `${base}.cast`, metadata: `${base}.json` }
      } catch {
        // Continue searching retained date directories.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error(`Recording files not found for ${recordingId}`)
}

test.describe('recording settings and service', () => {
  test('normalizes recording defaults and resolves tab hue theme colours', () => {
    const normalized = normalizeTerminalSettings({
      recording: {
        captureInput: 'yes',
        directory: '  ',
        openTimelineAfterSaving: 'no',
        recordNewTerminals: 'no',
        sensitiveInputPolicy: 'show',
      },
      theme: {
        cursor: '#6ac1ff',
        selectionBackground: '#32536b80',
        selectionForeground: '#f8fbff',
      },
    })

    expect(normalized.recording).toEqual(defaultTerminalSettings.recording)
    expect(normalized.theme.cursor).toBe(TAB_THEME_HUE_COLOR_VALUE)
    expect(normalized.theme.selectionBackground).toBe(TAB_THEME_HUE_COLOR_VALUE)
    expect(normalized.theme.selectionForeground).toBe('#000000')
    expect(resolveTerminalTheme(normalized, '#22cc88').cursor).toBe('#22cc88')
    expect(resolveTerminalTheme(normalized).cursor).toBe('#6ac1ff')

    expect(
      normalizeTerminalSettings({
        recording: {
          captureInput: false,
          directory: '~/CustomSessions',
          openTimelineAfterSaving: true,
          recordNewTerminals: true,
          sensitiveInputPolicy: 'mask',
        },
      }).recording,
    ).toEqual({
      captureInput: false,
      directory: '~/CustomSessions',
      openTimelineAfterSaving: true,
      recordNewTerminals: true,
      sensitiveInputPolicy: 'mask',
    })
  })

  test('writes asciicast metadata, masks sensitive input, lists, reads, and deletes recordings', async ({ tempDir }) => {
    const recordingDir = path.join(tempDir, 'recordings')
    const settings: TerminalSettings = {
      ...defaultTerminalSettings,
      recording: {
        ...defaultTerminalSettings.recording,
        captureInput: true,
        directory: recordingDir,
        sensitiveInputPolicy: 'mask',
      },
    }
    const changedStates: string[] = []
    const service = new TerminalRecordingService({
      getHomePath: () => tempDir,
      getSettings: () => settings,
      onStateChanged: (state) => changedStates.push(state.status),
    })

    const started = service.start('session-one', {
      color: '#22cc88',
      cols: 88,
      cwd: tempDir,
      projectColor: '#4477ff',
      projectTitle: 'Project One',
      rows: 26,
      shell: '/bin/zsh',
      title: 'Deploy Shell',
    })

    expect(started.status).toBe('recording')
    expect(started).not.toHaveProperty('castPath')
    expect(started).not.toHaveProperty('metadataPath')

    service.appendOutput('session-one', 'Password: ')
    service.appendInput('session-one', 'secret\n')
    service.appendOutput('session-one', 'done\n')
    service.appendResize('session-one', 100, 30)
    const stopped = service.finalize('session-one', 0)

    expect(stopped.status).toBe('idle')
    expect(changedStates).toContain('recording')
    expect(changedStates).toContain('idle')

    const files = await findRecordingFiles(recordingDir, started.recordingId ?? '')
    const castText = await readTextEventually(files.cast)
    const metadataText = await readTextEventually(files.metadata)
    const header = JSON.parse(castText.split(/\r?\n/, 1)[0] ?? '{}') as { title?: string; term?: { cols?: number; rows?: number } }
    const metadata = JSON.parse(metadataText) as { recordingState?: string; title?: string; eventCount?: number; theme?: { cursor?: string } }

    expect(header.title).toBe('Project One > Deploy Shell')
    expect(header.term).toMatchObject({ cols: 88, rows: 26 })
    expect(castText).not.toContain('secret')
    expect(castText).toContain('******\\n')
    expect(castText).toContain('"r","100x30"')
    expect(castText).toContain('"x","0"')
    expect(metadata).toMatchObject({
      recordingState: 'completed',
      title: 'Deploy Shell',
    })
    expect(metadata.eventCount).toBeGreaterThanOrEqual(4)
    expect(metadata.theme?.cursor).toBe('#22cc88')

    const recordings = await service.listRecordings()
    expect(recordings).toHaveLength(1)
    expect(recordings[0]).toMatchObject({
      projectTitle: 'Project One',
      recordingState: 'completed',
      title: 'Deploy Shell',
    })

    let loadedContent = ''
    let chunkStart = 0
    for (;;) {
      const chunk = await service.readRecordingChunk({
        recordingId: recordings[0].recordingId,
        start: chunkStart,
      })
      loadedContent += chunk.content
      chunkStart = chunk.nextOffset
      if (chunk.eof) {
        break
      }
    }
    expect(loadedContent).toBe(castText)
    await expect(service.readRecordingChunk({ recordingId: '../outside' })).rejects.toThrow(/invalid/)

    await service.deleteRecordingById(recordings[0].recordingId)
    await expect(service.listRecordings()).resolves.toEqual([])
  })

  test('drops sensitive typed text while preserving submit keys when configured', async ({ tempDir }) => {
    const recordingDir = path.join(tempDir, 'drop-recordings')
    const settings: TerminalSettings = {
      ...defaultTerminalSettings,
      recording: {
        ...defaultTerminalSettings.recording,
        captureInput: true,
        directory: recordingDir,
        sensitiveInputPolicy: 'drop',
      },
    }
    const service = new TerminalRecordingService({
      getHomePath: () => tempDir,
      getSettings: () => settings,
    })

    const started = service.start('session-two', { title: 'Secrets Shell' })
    service.appendOutput('session-two', 'token: ')
    service.appendInput('session-two', 'abc123\r')
    service.finalize('session-two')

    const files = await findRecordingFiles(recordingDir, started.recordingId ?? '')
    const castText = await readTextEventually(files.cast)
    expect(castText).not.toContain('abc123')
    expect(castText).toContain('"i","\\r"')
  })
})

/**
 * Records one terminal session that prints `marker`, into a directory of the
 * test's own, and leaves the project in front.
 */
async function recordTerminalOutput(
  appHarness: { openSettingsWindow: (options: { page: Page; sectionId: string }) => Promise<Page> },
  page: Page,
  recordingDir: string,
  marker: string,
): Promise<void> {
  await mkdir(recordingDir, { recursive: true })
  const settings = await appHarness.openSettingsWindow({ page, sectionId: 'recording-defaults' })
  await settings.locator('#section-recording-defaults').getByLabel('Recording directory', { exact: true }).fill(recordingDir)
  await settingsSwitch(settings, 'Open timeline after saving').uncheck()
  await expect(settings.locator('.settings-status')).toContainText('Saved')
  await settings.close()

  const terminalTab = page.locator('.project-workspace--active .terminal-tab-content').first()
  await terminalTab.click({ button: 'right' })
  await contextMenuItem(page, 'Start recording').click()
  await expect(terminalTab.getByRole('img', { name: 'Recording terminal session' })).toBeVisible()
  await page.locator('.project-workspace--active .xterm').first().click()
  const [first, rest] = [marker.slice(0, 3), marker.slice(3)]
  // Typed in two halves so the echoed command line never matches the marker.
  await page.keyboard.type(`printf '${first}%s\\n' ${rest}`)
  await page.keyboard.press('Enter')
  await expect(page.locator('.project-workspace--active .terminal-panel:visible .xterm-rows')).toContainText(marker)
  await terminalTab.click({ button: 'right' })
  await contextMenuItem(page, 'Stop recording').click()
  await expect(terminalTab.getByRole('img', { name: 'Recording terminal session' })).toHaveCount(0)
}

const recordingsTab = (page: Page) =>
  page.locator('[data-terminay-home-tab-panel="section:recordings"]')
const timelineItems = (page: Page) =>
  recordingsTab(page).locator('[data-terminay-recording-row]')

/**
 * Has the timeline read the server again. An empty timeline has no Refresh; it
 * reads again when it returns to the screen.
 */
async function readTimelineAgain(page: Page): Promise<void> {
  const refresh = recordingsTab(page).getByRole('button', { name: 'Refresh recordings' })
  if (await refresh.isVisible()) return refresh.click({ timeout: 1_000 })
  await page.locator('[data-terminay-home-section-tab="home"]').click({ timeout: 1_000 })
  await page.locator('[data-terminay-home-section-tab="recordings"]').click({ timeout: 1_000 })
}

/** The timeline, once it lists at least one recording. */
async function expectListedRecording(page: Page): Promise<void> {
  await expect(async () => {
    await readTimelineAgain(page)
    await expect(timelineItems(page).first()).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 10_000 })
}

test.describe('recordings in Home', () => {
  // @covers recording: Recordings timeline entry point
  test('the Recordings command selects Home and brings the timeline to the front', async ({
    appHarness,
    mainWindow,
    tempDir,
  }) => {
    await recordTerminalOutput(appHarness, mainWindow, path.join(tempDir, 'open-recordings'), 'rec-open-output')
    await expect(mainWindow.locator('.app-shell')).not.toHaveAttribute('data-terminay-selected-view', 'home')

    // Through the Command Bar.
    await openMacroLauncher(mainWindow)
    await mainWindow.getByLabel('Search commands').fill('recordings')
    await mainWindow.locator('[data-terminay-command-bar-item="open-recordings"]').click()
    await expect(mainWindow.locator('.app-shell')).toHaveAttribute('data-terminay-selected-view', 'home')
    await expectHomeSection(mainWindow, 'recordings')
    await expect(frontHomeTab(mainWindow)).toHaveAttribute('data-terminay-home-section', 'recordings')
    await expect(recordingsTab(mainWindow).getByRole('heading', { name: 'Recordings' })).toBeVisible()
    await expectListedRecording(mainWindow)
    await expect(recordingsTab(mainWindow).getByPlaceholder('Search recordings')).toBeVisible()
    await expect(homeTabChip(mainWindow, 'section:recordings')).toHaveCount(1)

    // Through the menu command, from a project: the open tab comes to the front.
    await mainWindow.locator('.project-tab').first().click()
    await expect(mainWindow.locator('.app-shell')).not.toHaveAttribute('data-terminay-selected-view', 'home')
    // The Command Bar closed when it sent the person to Home.
    await expect(mainWindow.getByRole('dialog', { name: 'Command bar' })).toHaveCount(0)
    await sendAppCommand(mainWindow, 'open-recordings')
    await expectHomeSection(mainWindow, 'recordings')
    await expect(homeTabChip(mainWindow, 'section:recordings')).toHaveCount(1)

    // Through its configurable shortcut.
    const isMac = await mainWindow.evaluate(() => navigator.userAgent.includes('Mac'))
    const shortcuts = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'keyboard-shortcuts' })
    const row = shortcutRow(shortcuts, /^Show recordings/)
    await recordShortcut(row)
    await shortcuts.keyboard.press(isMac ? 'Meta+Shift+Y' : 'Control+Shift+Y')
    await expect(row).toHaveAttribute('data-shortcut', 'CmdOrCtrl+Shift+Y')
    await expect(shortcuts.getByText('Saved', { exact: true })).toBeVisible()
    await shortcuts.close()
    await closeFrontHomeTab(mainWindow)
    await expect(homeTabChip(mainWindow, 'section:recordings')).toHaveCount(0)
    await mainWindow.locator('.project-tab').first().click()
    await mainWindow.locator('.project-workspace--active .terminal-panel').first().click()
    await mainWindow.keyboard.press(isMac ? 'Meta+Shift+Y' : 'Control+Shift+Y')
    await expectHomeSection(mainWindow, 'recordings')
    await expect(timelineItems(mainWindow).first()).toBeVisible()
  })

  // @covers recording: Read-only replay
  test('a replay opens as its own Home tab, once, and closing it deletes nothing', async ({
    appHarness,
    mainWindow,
    tempDir,
  }) => {
    await recordTerminalOutput(appHarness, mainWindow, path.join(tempDir, 'replay-recordings'), 'replay-visible-output')
    await sendAppCommand(mainWindow, 'open-recordings')
    await expectHomeSection(mainWindow, 'recordings')
    await expectListedRecording(mainWindow)
    const chipsBefore = await homeTabChips(mainWindow).count()

    // Replaying from the timeline: a new tab in front, titled for the
    // recording, with the timeline still open behind it.
    await recordingsTab(mainWindow).getByPlaceholder('Search recordings').fill('Terminal')
    await timelineItems(mainWindow).first().click()
    const replayChip = homeTabChip(mainWindow, 'recording:')
    await expect(replayChip).toHaveCount(1)
    await expect(replayChip).not.toHaveAttribute('title', 'Recording')
    await expect(homeTabChips(mainWindow)).toHaveCount(chipsBefore + 1)
    await expect(homeTabChip(mainWindow, 'section:recordings')).toHaveCount(1)
    const replay = frontHomeTab(mainWindow)
    await expect(replay).toHaveAttribute('data-terminay-home-tab-panel', /^recording:/)
    // Replay belongs to Recordings: the sidebar keeps Recordings current.
    await expectHomeSection(mainWindow, 'recordings')
    await expect(mainWindow.locator('[data-terminay-home-section-tab="recordings"]')).toHaveAttribute('aria-selected', 'true')

    // The replay player, as it was in its own window.
    await expect(replay.getByRole('button', { name: 'Play replay' })).toBeEnabled()
    await expect(replay.getByLabel('Replay zoom')).toHaveValue('Fit')
    await replay.getByLabel('Zoom presets').click()
    await mainWindow.getByRole('option', { name: '125%' }).click()
    await expect(replay.getByLabel('Replay zoom')).toHaveValue('125%')
    await replay.getByLabel('Replay zoom').fill('6%')
    await replay.getByLabel('Replay zoom').press('Enter')
    await expect(replay.getByLabel('Replay zoom')).toHaveValue('6%')
    await replay.getByLabel('Replay zoom').fill('Fit')
    await replay.getByLabel('Replay zoom').press('Enter')
    // Palette and speed are menus that grow out of their buttons.
    const palette = replay.locator('[data-terminay-replay-palette]')
    await palette.click()
    await mainWindow.getByRole('menuitemradio', { name: /^Current/ }).click()
    await expect(palette).toHaveAttribute('data-terminay-replay-palette', 'current')
    await expect(palette).toContainText('Current')
    const speed = replay.locator('[data-terminay-replay-speed]')
    await speed.click()
    await mainWindow.getByRole('menuitemradio', { name: '2x', exact: true }).click()
    await expect(speed).toHaveAttribute('data-terminay-replay-speed', '2')
    await expect(speed).toContainText('2x')
    await expect(replay.locator('.recordings-terminal .xterm-screen')).toBeVisible()
    await replay.getByRole('button', { name: 'Play replay' }).click()
    await expect(replay.locator('.recordings-terminal .xterm-rows')).toContainText('replay-visible-output', {
      timeout: 15_000,
    })
    const stage = await replay.locator('.recordings-terminal-stage').boundingBox()
    expect(stage?.width ?? 0).toBeGreaterThan(200)
    expect(stage?.height ?? 0).toBeGreaterThan(100)

    // Replaying the same recording twice brings the one tab back.
    await homeTabChip(mainWindow, 'section:recordings').click()
    await expect(frontHomeTab(mainWindow)).toHaveAttribute('data-terminay-home-tab-panel', 'section:recordings')
    await timelineItems(mainWindow).first().click()
    await expect(frontHomeTab(mainWindow)).toHaveAttribute('data-terminay-home-tab-panel', /^recording:/)
    await expect(replayChip).toHaveCount(1)

    // Closing a replay leaves the recording in the timeline.
    await closeFrontHomeTab(mainWindow)
    await expect(replayChip).toHaveCount(0)
    await expect(frontHomeTab(mainWindow)).toHaveAttribute('data-terminay-home-tab-panel', 'section:recordings')
    await recordingsTab(mainWindow).getByRole('button', { name: 'Refresh recordings' }).click()
    await expect(timelineItems(mainWindow).first()).toBeVisible()
  })

  // @covers recording: Deleting a recording offers Undo
  // @covers recording: Timeline shows the server's current recordings
  // @covers recording: An empty timeline offers Settings
  test('deleting a recording from its replay removes it from the timeline', async ({
    appHarness,
    mainWindow,
    tempDir,
  }) => {
    await recordTerminalOutput(appHarness, mainWindow, path.join(tempDir, 'delete-recordings'), 'delete-visible-output')
    await sendAppCommand(mainWindow, 'open-recordings')
    await expectHomeSection(mainWindow, 'recordings')
    await expectListedRecording(mainWindow)
    const rowsBefore = await timelineItems(mainWindow).count()

    await timelineItems(mainWindow).first().click()
    const replay = frontHomeTab(mainWindow)
    await expect(replay).toHaveAttribute('data-terminay-home-tab-panel', /^recording:/)
    const dialogs = await appHarness.dialogs()
    await dialogs.clearCalls()
    await replay.getByRole('button', { name: 'Delete' }).click()

    // Nothing is asked. The replay closes, and the timeline no longer lists
    // the recording and offers Undo.
    await expect(frontHomeTab(mainWindow)).toHaveAttribute('data-terminay-home-tab-panel', 'section:recordings')
    const toast = recordingsTab(mainWindow).locator('.tds-toast')
    await expect(toast).toContainText('deleted.')
    await expect(timelineItems(mainWindow)).toHaveCount(rowsBefore - 1)
    expect((await dialogs.getCalls()).filter((call) => call.kind === 'confirm')).toEqual([])

    // Undo puts it back: the server was never told.
    await toast.getByRole('button', { name: 'Undo' }).click()
    await expect(toast).toHaveCount(0)
    await expect(timelineItems(mainWindow)).toHaveCount(rowsBefore)
    await recordingsTab(mainWindow).getByRole('button', { name: 'Refresh recordings' }).click()
    await expect(timelineItems(mainWindow)).toHaveCount(rowsBefore)

    // Deleted from its row and the toast closed, it is gone after a fresh read.
    await recordingsTab(mainWindow).getByRole('button', { name: /^More for /u }).first().click()
    await mainWindow.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    await expect(timelineItems(mainWindow)).toHaveCount(rowsBefore - 1)
    // It was the only one: the page is empty at once, with Undo still offered.
    expect(rowsBefore).toBe(1)
    const emptyAction = recordingsTab(mainWindow).getByRole('button', { name: 'Open Settings › Recording' })
    await expect(emptyAction).toBeVisible()
    await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible()
    await toast.getByRole('button', { name: 'Close' }).click()
    await expect(toast).toHaveCount(0)
    await readTimelineAgain(mainWindow)
    await expect(emptyAction).toBeVisible()
    await expect(timelineItems(mainWindow)).toHaveCount(0)
  })
})

/** The server id stamped on the first recording found under a root. */
async function recordingServerId(root: string): Promise<string> {
  for (const day of await readdir(root, { withFileTypes: true })) {
    if (!day.isDirectory()) continue
    for (const file of await readdir(path.join(root, day.name))) {
      if (!file.endsWith('.json')) continue
      const metadata = JSON.parse(await readFile(path.join(root, day.name, file), 'utf8')) as { serverId?: unknown }
      if (typeof metadata.serverId === 'string' && metadata.serverId !== '') return metadata.serverId
    }
  }
  throw new Error('No recording under the server root names its server')
}

/** The embedded server's own recording root, once it holds a recording. */
async function findServerRecordingRoot(userDataDir: string): Promise<string> {
  const deadline = Date.now() + 10_000
  const search = async (directory: string): Promise<string | undefined> => {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => undefined)
    if (entries === undefined) return undefined
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const child = path.join(directory, entry.name)
      if (entry.name === 'server-recordings') return child
      const found = await search(child)
      if (found !== undefined) return found
    }
    return undefined
  }
  while (Date.now() < deadline) {
    const found = await search(userDataDir)
    if (found !== undefined) return found
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('The embedded server recording root was not found')
}

/**
 * Many finished recordings in the timeline's root, as "record new terminals"
 * leaves them: the oldest named `ancient N`, the rest `seeded N`.
 */
async function seedRecordings(home: string, root: string, ancient: number, seeded: number): Promise<void> {
  // Made by the same server as the recording already there, so it lists them.
  const serverId = await recordingServerId(root)
  const service = new RecordingService({ homeDirectory: home, recordingRoot: root, serverId })
  const record = (sessionId: string, title: string) => {
    service.start(sessionId, { title })
    service.appendOutput(sessionId, `${title} output\r\n`)
    service.finalize(sessionId)
  }
  for (let index = 0; index < ancient; index += 1) record(`ancient-${index}`, `ancient ${index}`)
  for (let index = 0; index < seeded; index += 1) record(`seeded-${index}`, `seeded ${index}`)
  service.shutdown()
}

test.describe('a timeline longer than one page', () => {
  // @covers recording: Timeline pages through every recording
  test('Load more reaches every recording, and search and replay reach the oldest', async ({
    appHarness,
    mainWindow,
    tempDir,
    userDataDir,
  }, testInfo) => {
    await recordTerminalOutput(appHarness, mainWindow, path.join(tempDir, 'many-recordings'), 'many-visible-output')
    // Recordings the server finds where it keeps its own, as many as "record
    // new terminals" leaves behind.
    await seedRecordings(tempDir, await findServerRecordingRoot(userDataDir), 5, 240)
    await sendAppCommand(mainWindow, 'open-recordings')
    await expectHomeSection(mainWindow, 'recordings')
    const timeline = recordingsTab(mainWindow)
    const count = timeline.locator('[data-terminay-recordings-count]')
    const loadMore = timeline.getByRole('button', { name: 'Load more' })

    // One page of 200 is shown, and the count is every recording on the server.
    await expect(async () => {
      await timeline.getByRole('button', { name: 'Refresh recordings' }).click()
      await expect(count).toHaveText('246 recordings', { timeout: 1_000 })
    }).toPass({ timeout: 15_000 })
    await expect(timelineItems(mainWindow)).toHaveCount(200)
    await expect(timeline.getByText('ancient 0', { exact: true })).toHaveCount(0)
    await loadMore.scrollIntoViewIfNeeded()
    await saveReviewImage(mainWindow, testInfo, 'screenshots', 'recordings-load-more.png')

    // Searching asks the server: the oldest recordings match though only the
    // newest page has been read.
    const searchBox = timeline.getByPlaceholder('Search recordings')
    await searchBox.fill('ancient')
    await expect(timelineItems(mainWindow)).toHaveCount(5)
    await expect(count).toHaveText('5 of 246 recordings')
    await expect(loadMore).toHaveCount(0)
    await saveReviewImage(mainWindow, testInfo, 'screenshots', 'recordings-search-oldest.png')

    // A search that matches nothing, cleared, shows the newest page again.
    await searchBox.fill('no-such-recording')
    await expect(timeline.getByText('No recordings match.')).toBeVisible()
    await searchBox.fill('')
    await expect(searchBox).toBeFocused()
    await expect(timelineItems(mainWindow)).toHaveCount(200)
    await expect(searchBox).toBeFocused()
    await expect(timeline.getByText(/^No recordings yet/u)).toHaveCount(0)
    await expect(count).toHaveText('246 recordings')

    // Load more adds the rest below, and goes once all are shown.
    await loadMore.click()
    await expect(timelineItems(mainWindow)).toHaveCount(246)
    await expect(loadMore).toHaveCount(0)
    await expect(timeline.getByText('ancient 0', { exact: true })).toBeVisible()
    await saveReviewImage(mainWindow, testInfo, 'screenshots', 'recordings-all-loaded.png')

    // A refresh reads as many again as are shown.
    await timeline.getByRole('button', { name: 'Refresh recordings' }).click()
    await expect(timelineItems(mainWindow)).toHaveCount(246)

    // Deleting a recording from beyond the first page: it goes, and the count
    // falls by one while Undo is offered and after.
    await timeline.getByRole('button', { name: 'More for ancient 0' }).click()
    await mainWindow.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    await expect(timeline.getByText('ancient 0', { exact: true })).toHaveCount(0)
    await expect(count).toHaveText('245 recordings')
    const toast = timeline.locator('.tds-toast')
    await toast.getByRole('button', { name: 'Close' }).click()
    await expect(toast).toHaveCount(0)
    await expect(count).toHaveText('245 recordings')
    await timeline.getByRole('button', { name: 'Refresh recordings' }).click()
    await expect(timelineItems(mainWindow)).toHaveCount(245)
    await expect(count).toHaveText('245 recordings')

    // A recording from beyond the first page replays.
    await searchBox.fill('ancient 1')
    await expect(timelineItems(mainWindow)).toHaveCount(1)
    await timeline.getByText('ancient 1', { exact: true }).click()
    const replay = frontHomeTab(mainWindow)
    await expect(replay).toHaveAttribute('data-terminay-home-tab-panel', /^recording:/)
    await expect(replay.getByText('This recording is no longer on the server')).toHaveCount(0)
    await expect(replay.getByRole('button', { name: 'Play replay' })).toBeEnabled()
    await replay.getByRole('button', { name: 'Play replay' }).click()
    await expect(replay.locator('.recordings-terminal .xterm-rows')).toContainText('ancient 1 output', {
      timeout: 15_000,
    })
  })
})


// @covers recording: Shared terminal tab recording state
// @covers recording: Accessible recording indicator
browserTest('recording controls follow the same terminal across two browser views', {
  tag: BROWSER_WORKSPACE,
}, async ({ browser, browserWorkspace, mainWindow }, testInfo) => {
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
