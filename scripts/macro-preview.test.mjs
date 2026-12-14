import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { transform } from 'esbuild'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'

let macroSettingsPath = ''
const macroSettings = await importTransformed('../src/macroSettings.ts')

test('macro preview renders legacy fields and the supported Eta subset', () => {
  assert.equal(
    macroSettings.renderMacroTemplate(
      "Hello {{Name}} <% if (enabled === true) { %>yes<% } else { %>no<% } %> <%= it.Name %>",
      { Name: 'Ada', enabled: true },
    ),
    'Hello Ada yes Ada',
  )
  assert.equal(
    macroSettings.renderMacroTemplate("<% if (enabled === true) { %>yes<% } else { %>no<% } %>", { enabled: false }),
    'no',
  )
})

test('macro preview fails closed for executable Eta', () => {
  const preview = macroSettings.tryRenderMacroTemplate('<% process.exit() %>', {})
  assert.match(preview, /^Template error:/)
  // The Macros window shows such a template as written; rendering it throws.
  assert.throws(() => macroSettings.renderMacroTemplate('<% process.exit() %>', {}))
})

test('macro preview renders what the window needs: a missing value, a marked value, a field-driven wait', () => {
  // An input with no value renders as nothing, so the window substitutes a
  // marker first and shows the input's label where the marker lands.
  assert.equal(macroSettings.renderMacroTemplate('merge into {{branch}}.', {}), 'merge into .')
  assert.equal(macroSettings.renderMacroTemplate('merge into {{branch}}.', { branch: '' }), 'merge into .')
  assert.equal(
    macroSettings.renderMacroTemplate('merge into {{branch}} then <%= branch %>.', { branch: '\u00010\u0001' }),
    'merge into \u00010\u0001 then \u00010\u0001.',
  )
  assert.equal(macroSettings.renderMacroDurationMs('{Delay}', { Delay: 2.5 }), 2500)
  assert.equal(macroSettings.renderMacroDurationMs('3', {}), 3000)
  // A wait whose field has no value yet cannot be timed; the window shows it as written.
  assert.throws(() => macroSettings.renderMacroDurationMs('{Delay}', {}), /non-negative number of seconds/)
})

test('a stored step the client does not know is kept as unsupported, never as text', () => {
  const [macro] = macroSettings.normalizeMacros([
    { id: 'm', title: 'M', category: ' Release ', steps: [{ id: 's', type: 'secret', secretId: 'api-token' }, { id: 'k', type: 'key', key: 'Enter' }] },
  ])
  assert.deepEqual(macro.steps[0], { id: 's', type: 'unsupported', sourceType: 'secret' })
  assert.equal(JSON.stringify(macro).includes('api-token'), false)
  assert.equal(macro.category, 'Release')
  assert.equal(macro.submitMode, 'type-and-submit')
  // Normalising again keeps the original type name.
  assert.deepEqual(macroSettings.normalizeMacros([macro])[0].steps[0], macro.steps[0])
})

test('macro placeholder discovery stays aligned with safe Eta interpolation and conditions', () => {
  assert.deepEqual(
    macroSettings.mergeFieldsWithSteps([
      { id: 'step-1', type: 'type', content: '<%= message %><% if (enabled === true) { %>{{Name}}<% } %>' },
    ], []).map((field) => field.name),
    ['Name', 'message', 'enabled'],
  )
})

async function importTransformed(relativePath) {
  const source = await readFile(new URL(relativePath, import.meta.url), 'utf8')
  const transformed = await transform(source, {
    format: 'esm',
    loader: 'ts',
    platform: 'node',
    target: 'node20',
  })
  const directory = await mkdtemp(join(tmpdir(), 'terminay-macro-preview-'))
  const outputPath = join(directory, 'macroSettings.mjs')
  await writeFile(outputPath, transformed.code)
  macroSettingsPath = outputPath
  test.after(async () => rm(directory, { force: true, recursive: true }))
  return import(outputPath)
}

// A backtracking regex blocks the thread it runs on, so each adversarial
// template is handled in a worker that is terminated at the deadline.
const DEADLINE_MS = 1_000

function runInWorker(operation, template) {
  const worker = new Worker(
    `
      const { parentPort, workerData } = require('node:worker_threads')
      import(workerData.moduleUrl).then((macros) => {
        parentPort.postMessage('ready')
        const started = performance.now()
        if (workerData.operation === 'render') macros.tryRenderMacroTemplate(workerData.template, { x: 'a' })
        else if (workerData.operation === 'duration') { try { macros.renderMacroDurationMs(workerData.template, {}) } catch {} }
        else macros.extractAllMacroPlaceholders({ steps: [{ id: 's', type: 'type', content: workerData.template }] })
        parentPort.postMessage({ elapsedMs: performance.now() - started })
      })
    `,
    { eval: true, workerData: { moduleUrl: pathToFileURL(macroSettingsPath).href, operation, template } },
  )
  return new Promise((resolve, reject) => {
    let timer
    let settled = false
    const settle = (callback) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void worker.terminate()
      callback()
    }
    worker.on('error', (error) => settle(() => reject(error)))
    worker.on('exit', (code) => settle(() => reject(new Error(`worker exited with code ${code} before reporting`))))
    worker.on('message', (message) => {
      if (message === 'ready') {
        timer = setTimeout(() => settle(() => resolve({ timedOut: true })), DEADLINE_MS)
        return
      }
      settle(() => resolve({ timedOut: false, ...message }))
    })
  })
}

async function assertBounded(operation, template) {
  const result = await runInWorker(operation, template)
  assert.equal(result.timedOut, false, `${operation} did not finish within ${DEADLINE_MS} ms: a template regex backtracks catastrophically`)
}

test('adversarial templates are previewed and scanned for inputs in bounded time', async () => {
  const spaces = ' '.repeat(16_000)
  for (const quote of ["'", '"']) {
    await assertBounded('render', `<% if (x === ${quote}${'\\'.repeat(60)} %>body<% } %>`)
  }
  await assertBounded('render', `<%${spaces}`)
  await assertBounded('extract', `<%${spaces}`)
  await assertBounded('render', `{{${spaces}`)
  await assertBounded('extract', `{{${spaces}`)
  await assertBounded('extract', `{${spaces}`)
  await assertBounded('duration', `{${spaces}`)
  // Quadratic, not catastrophic: still well under a second at the 16 KiB string limit.
  await assertBounded('extract', `<% if (Name === ${"'\\".repeat(8_000)} %>`)
  await assertBounded('extract', `<%${'<%'.repeat(8_000)}`)
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a JavaScript template literal is the test input
  await assertBounded('extract', `<% if (Name === \`${'${}'.repeat(40)} %>`)
})

test('macro preview reads condition literals, tag markers and braces as the server does', () => {
  assert.match(macroSettings.tryRenderMacroTemplate("<% if (x === 'a\\') { %>yes<% } %>", { x: 'a\\' }), /^Template error:/)
  assert.match(macroSettings.tryRenderMacroTemplate("<% if (x === 'a\\\\'b') { %>yes<% } %>", { x: "a\\\\'b" }), /^Template error:/)
  assert.equal(macroSettings.renderMacroTemplate("<% if (x === 'it\\'s') { %>yes<% } %>", { x: "it's" }), 'yes')
  assert.equal(macroSettings.renderMacroTemplate("<% if (x === 'a\\\nb') { %>yes<% } else { %>no<% } %>", { x: 'a\\\nb' }), 'yes')
  const values = { name: 'Ada', on: true }
  assert.equal(macroSettings.renderMacroTemplate('[<%-= name -%>][<%_ =name _%>][<%=name%>][<%~ it.name %>]', values), '[Ada][Ada][Ada][Ada]')
  assert.equal(macroSettings.renderMacroTemplate('[<%- if (on === true) { -%>y<%_ } else { _%>n<% } %>]', values), '[y]')
  assert.equal(macroSettings.renderMacroTemplate('{{ name }}/{{}}/{{ }}/{{ name }', values), 'Ada/{{}}//{{ name }')
  assert.equal(macroSettings.renderMacroTemplate("echo ${HOME} | awk '{print $1}'", {}), "echo ${HOME} | awk '{print $1}'")
  assert.equal(macroSettings.renderMacroTemplate('{{ v }}', { v: '{{Name}} <%= x %>' }), '{{Name}} <%= x %>')
  assert.equal(macroSettings.renderMacroDurationMs('{ Delay }', { Delay: 2 }), 2000)
  assert.deepEqual(
    macroSettings.extractAllMacroPlaceholders({ steps: [{ id: 's', type: 'type', content: '{{ Name }} {{}} <%= it.Other -%> <%- if (Flag === true) { %><% } %>' }] }),
    ['Name', 'Other', 'Flag'],
  )
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a JavaScript template literal is the test input
  const templateLiterals = '<%= `${Hidden}` %><% if (Shown === `a${b}c`) { %><% } %>'
  assert.deepEqual(
    macroSettings.extractAllMacroPlaceholders({ steps: [{ id: 's', type: 'type', content: templateLiterals }] }),
    ['Shown'],
  )
})
