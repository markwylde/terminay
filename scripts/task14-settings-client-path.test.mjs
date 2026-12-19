import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const settingsWindow = await readFile('src/components/SettingsWindow.tsx', 'utf8')
const settingsHook = await readFile('src/hooks/useTerminalSettings.ts', 'utf8')
const app = await readFile('src/App.tsx', 'utf8')
const remoteAccessController = await readFile('src/workspace/useRemoteAccessController.ts', 'utf8')
const macrosWindow = `${await readFile('src/components/macros/useMacroEditor.ts', 'utf8')}\n${await readFile('src/components/macros/macroLibrarySource.ts', 'utf8')}`
const task14 = await readFile('openspec/changes/archive/2026-07-27-server-settings-secrets-and-macros/tasks.md', 'utf8')

test('production settings editor persists through the shared SettingsClient', () => {
  assert.match(settingsHook, /return \{ \.\.\.state, settingsClient \}/)
  assert.match(settingsWindow, /settingsClient\.update<TerminalSettings>/)
  assert.match(settingsWindow, /settingsClient\.updatePlace<TerminalSettings>/)
  assert.match(settingsWindow, /settingsClient\.reset<TerminalSettings>/)
  assert.match(settingsWindow, /settingsClient\.resetPlace<TerminalSettings>/)
  assert.doesNotMatch(settingsWindow, /window\.terminay\.(?:update|reset)TerminalSettings/)
  assert.match(task14, /\[x\] 4\.5 Route the production settings editor's persisted updates and reset/)
})

test('workspace persists settings through SettingsClient and never writes pairing state with them', () => {
  assert.match(app, /settingsClient\.update<[^>]+>\(/)
  assert.doesNotMatch(
    app,
    /settingsClient\.update<[^>]+>\([\s\S]{0,500}?remoteAccess/u,
  )
  assert.doesNotMatch(app, /window\.terminay\.(?:get|update)TerminalSettings/)
  assert.doesNotMatch(remoteAccessController, /terminayTerminalSettingsCompatibilityHost/)
  assert.doesNotMatch(remoteAccessController, /settingsClient\.update/)
})

test('dictation secrets travel only through the server credential operations', () => {
  assert.match(settingsWindow, /serverAiClient\.setDictationCredential\(\s*dictationOpenAiKeyDraft/)
  assert.match(settingsWindow, /serverAiClient\.clearDictationCredential\(/)
  assert.doesNotMatch(settingsWindow, /window\.terminay\.(?:saveDictationOpenAiKey|clearDictationOpenAiKey)/)
  assert.doesNotMatch(
    settingsWindow,
    /settingsClient\.\w+(?:<[^>]+>)?\([^;]*dictationOpenAiKeyDraft/u,
  )
  assert.doesNotMatch(macrosWindow, /useLegacyMacroSettingsCapability/)
})

test('the Macros window and the macro run path reference no secret operation', async () => {
  const macroSettingsHook = await readFile('src/hooks/useMacroSettings.ts', 'utf8')
  const runController = await readFile('src/workspace/useMacroRunController.ts', 'utf8')
  for (const source of [macrosWindow, macroSettingsHook, runController, app]) {
    assert.doesNotMatch(source, /getSecrets|getDecryptedSecret|saveSecret|deleteSecret|SecretDefinition/)
  }
  assert.match(macrosWindow, /createMacroLibrarySource\(macroSettingsClient\)/)
  assert.match(macrosWindow, /client\.saveMacroLibrary/)
  assert.match(macroSettingsHook, /export type MacroSettingsClient = MacroDefinitionsClient/)
})
