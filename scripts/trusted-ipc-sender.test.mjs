import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { build } from 'esbuild'

const directory = await mkdtemp(join(tmpdir(), 'terminay-trusted-ipc-'))
const output = join(directory, 'trustedIpcSender.mjs')
await build({ bundle: true, entryPoints: ['electron/trustedIpcSender.ts'], format: 'esm', logLevel: 'silent', outfile: output, platform: 'node' })
const { assertTrustedIpcSender } = await import(pathToFileURL(output).href)
test.after(async () => { await rm(directory, { recursive: true, force: true }) })

function event(url = 'file:///app/dist/index.html') {
  const mainFrame = { url }
  return { sender: { mainFrame }, senderFrame: mainFrame }
}
const options = { isKnownWindow: () => true, isAllowedNavigation: (url) => url.startsWith('file:///app/dist/') }

test('accepts only known top-level Terminay app renderer senders', () => {
  assert.doesNotThrow(() => assertTrustedIpcSender(event(), options))
  assert.throws(() => assertTrustedIpcSender({ ...event(), senderFrame: { url: 'file:///app/dist/index.html' } }, options), /top-level/u)
  assert.throws(() => assertTrustedIpcSender(event('https://attacker.example'), options), /application origin/u)
  assert.throws(() => assertTrustedIpcSender(event(), { ...options, isKnownWindow: () => false }), /registered BrowserWindow/u)
})

// Privileged IPC reaches the main process from exactly two kinds of document:
// the Terminay application shell (assertTrustedAppSender: top-level frame of a
// registered app BrowserWindow on the app origin) and a bound server UI
// document (assertBoundServerUiEvent: top-level frame of a bound window on that
// binding's expected origin). Secrets IPC was removed with macro secrets
// (5429e2c4b, ADR-0057) and must not come back unguarded.
const APP_SENDER = 'assertTrustedAppSender'
const SERVER_UI_SENDER = 'assertBoundServerUiEvent'

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

/** Each ipcMain registration with the source between it and the next one,
 * widened to a named listener's declaration when it is registered by name. */
function registrations(source) {
  const matcher = /ipcMain\.(?:handle|handleOnce|on|once)\(\s*([^,]+?)\s*,/gu
  return [...source.matchAll(matcher)].map((registration) => {
    const channel = registration[1]
    const offset = registration.index ?? 0
    const nextRegistration = source.indexOf('ipcMain.', offset + registration[0].length)
    let handler = source.slice(offset, nextRegistration === -1 ? undefined : nextRegistration)
    const namedListener = handler.match(
      new RegExp(`ipcMain\\.(?:on|once)\\(\\s*${escapeRegExp(channel)}\\s*,\\s*([A-Za-z_$][\\w$]*)\\s*\\)`, 'u'),
    )?.[1]
    if (namedListener !== undefined) {
      const listenerDeclaration = source.lastIndexOf(`const ${namedListener} =`, offset)
      if (listenerDeclaration !== -1) handler = source.slice(listenerDeclaration, offset)
    }
    return { channel, handler }
  })
}

function functionBody(source, name) {
  const start = source.search(new RegExp(`function ${name}\\(`, 'u'))
  assert.notEqual(start, -1, `${name} is declared`)
  const next = source.slice(start + 1).search(/\n(?:export )?(?:async )?function /u)
  return next === -1 ? source.slice(start) : source.slice(start, start + 1 + next)
}

test('remaining privileged handlers enforce trusted renderer provenance first', async () => {
  const source = await readFile(new URL('../electron/main.ts', import.meta.url), 'utf8')
  const guardedChannels = [
    ['test:create-server-terminal', APP_SENDER],
    ['test:send-app-command', APP_SENDER],
    ['test:app-command-complete', APP_SENDER],
    ['test:set-ai-tab-metadata-mock', SERVER_UI_SENDER],
    ['test:get-workspace-command-records', SERVER_UI_SENDER],
  ]

  for (const [channel, assertion] of guardedChannels) {
    const registration = registrations(source).find((entry) => entry.channel === `'${channel}'`)
    assert.ok(registration, `${channel} is registered in electron/main.ts`)
    assert.match(
      registration.handler,
      new RegExp(`^[\\s\\S]{0,420}?${assertion}\\(event\\)`, 'u'),
      `${channel} must establish trusted top-level renderer provenance`,
    )
  }

  for (const channel of ['secrets:save', 'secrets:get-decrypted', 'secrets:list', 'secrets:delete']) {
    assert.doesNotMatch(source, new RegExp(`'${escapeRegExp(channel)}'`, 'u'), `${channel} was removed with macro secrets`)
  }
})

test('both sender assertions require the top-level frame of a known window and origin', async () => {
  const main = await readFile(new URL('../electron/main.ts', import.meta.url), 'utf8')
  const appSender = functionBody(main, APP_SENDER)
  assert.match(appSender, /assertTrustedIpcSender\(event,/u)
  assert.match(appSender, /isAllowedNavigation: isAppNavigation/u)
  assert.match(appSender, /isTrustedAppWindow\(window\)/u)

  const host = await readFile(new URL('../electron/serverUiHost.ts', import.meta.url), 'utf8')
  assert.match(functionBody(host, SERVER_UI_SENDER), /bindingForEvent\(event\)/u)
  const binding = functionBody(host, 'bindingForEvent')
  assert.match(binding, /bindings\.get\(event\.sender\.id\)/u)
  assert.match(binding, /senderOrigin !== binding\.expectedOrigin/u)
  assert.match(binding, /senderFrame !== event\.sender\.mainFrame/u)
  assert.match(binding, /throw new Error/u)
})

test('all direct and modular privileged IPC registrations establish provenance', async () => {
  const files = [
    ['electron/main.ts', new RegExp(`(?:${APP_SENDER}|${SERVER_UI_SENDER})\\(event\\)`, 'u')],
    // Server UI host channels resolve their binding (or the clipboard sharing
    // wrapper that does) before reading any state.
    ['electron/serverUiHost.ts', /(?:bindingForEvent|bindingForDocument|sharing)\(event\)/u],
    // Per-document byte endpoints act only for their own bound sender.
    ['electron/serverUiDocumentEndpoint.ts', /isBoundDocument\(event\)|event\.sender === sender|activeRemoteEndpoints\s*\.get\(event\.sender\.id\)/u],
  ]

  for (const [relativePath, assertion] of files) {
    const source = await readFile(new URL(`../${relativePath}`, import.meta.url), 'utf8')
    const found = registrations(source)
    assert.ok(found.length > 0, `${relativePath} contains IPC registrations`)
    for (const { channel, handler } of found) {
      assert.match(handler, assertion, `${relativePath} ${channel} establishes trusted renderer provenance`)
    }
  }

  const host = await readFile(new URL('../electron/serverUiHost.ts', import.meta.url), 'utf8')
  assert.match(host, /const sharing = \(event: IpcMainInvokeEvent\) => \{\s*const binding = bindingForEvent\(event\)/u)
  // The stricter check is the same one, and then the document's own path.
  const document = functionBody(host, 'bindingForDocument')
  assert.match(document, /const binding = bindingForEvent\(event\)/u)
  assert.match(document, /!isBoundDocument\(binding, event\.senderFrame\?\.url \?\? ''\)\)\s*throw new Error/u)
})
