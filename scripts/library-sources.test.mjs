// How Macros and Workflows tell the shared autosave store what to send.
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const directory = await mkdtemp(join(process.cwd(), '.library-sources-test-'))
process.on('exit', () => rmSync(directory, { recursive: true, force: true }))
const outfile = join(directory, 'sources.cjs')
await build({
  stdin: {
    contents: `
      export * from './src/components/macros/macroLibrarySource.ts'
      export * from './src/components/workflows/workflowLibrarySource.ts'
      export * from './src/components/workflows/workflowLibraryModel.ts'
      export * from './src/components/workflows/workflowOutlineModel.ts'
      export { LibraryAutosave } from './src/components/settings/libraryAutosave.ts'
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  outfile,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  external: ['react', 'react-dom'],
  alias: {
    '@terminay/client-core': './packages/client-core/src/index.ts',
    '@terminay/protocol': './packages/protocol/src/index.ts',
  },
  logLevel: 'silent',
})
const sources = createRequire(import.meta.url)(outfile)

const field = (extra = {}) => ({
  id: 'f1', name: 'env', label: 'Env', type: 'select', required: true, description: '', placeholder: '', defaultValue: 'gone', options: [], ...extra,
})
const macro = (extra = {}) => ({
  id: 'm1', title: 'Deploy', description: '', category: '', submitMode: 'type-only', template: '',
  steps: [{ id: 's1', type: 'type', content: 'deploy {{env}}' }], fields: [], ...extra,
})

// @covers macros: A macro that cannot be saved keeps its edits
// @covers macros: Select option editing and validation
test('a macro without a name or with bad choices says why', () => {
  assert.deepEqual(sources.macroProblems(macro()), [])
  assert.deepEqual(sources.macroProblems(macro({ title: '  ' })), ['A macro needs a name.'])
  const choices = (optionsText) => sources.macroProblems(macro({ fields: [field({ optionsText })] }))
  assert.deepEqual(choices(''), ['"Deploy: Env" needs at least one choice.'])
  assert.deepEqual(choices('First|'), ['"Deploy: Env" choice line 1 must be "label|value" or a single label.'])
  assert.deepEqual(choices('a|1\nb|1'), ['"Deploy: Env" has the choice value "1" more than once.'])
  assert.deepEqual(choices('Staging|staging\nProduction'), [])
})

// @covers macros: Select option editing and validation
test('a save parses the choices, and shows the default it reset', async () => {
  let sent
  const source = sources.createMacroLibrarySource({
    saveMacroLibrary: async (library, revision) => {
      sent = library
      return { ...library, revision: revision + 1, supportsCategories: true }
    },
  })
  const edited = macro({ fields: [field({ optionsText: 'Staging|staging\nProduction|prod' })] })
  const saved = source.contentOf(await source.send({ items: [edited], categories: [] }, 1)).items[0]
  assert.equal('optionsText' in sent.macros[0].fields[0], false)
  assert.deepEqual(sent.macros[0].fields[0].options, [{ label: 'Staging', value: 'staging' }, { label: 'Production', value: 'prod' }])
  const shown = source.acknowledge(edited, edited, saved)
  assert.equal(shown.fields[0].defaultValue, 'staging')
  assert.equal(shown.fields[0].optionsText, 'Staging|staging\nProduction|prod', 'the typed text is left alone')
  const since = macro({ fields: [field({ optionsText: 'Staging|staging\nQA' })] })
  assert.equal(source.acknowledge(since, edited, saved), since, 'an input changed since the save is left alone')
})

// @covers macros: A macro that cannot be saved keeps its edits
test('what the server would cut, replace or refuse in a macro is said instead', () => {
  const steps = (...given) => sources.macroProblems(macro({ steps: given.map((one, index) => ({ id: `s${index}`, ...one })) }))
  const wait = (durationSeconds) => steps({ type: 'wait_time', durationSeconds })
  for (const good of ['1', '2.5', ' 3 ', '{Delay}', '{{Delay}}']) assert.deepEqual(wait(good), [], good)
  for (const bad of ['', '10s', '-1', '{}']) assert.equal(wait(bad).length, 1, bad)
  assert.match(wait('10s')[0], /"10s" is not a wait/)
  assert.deepEqual(steps({ type: 'type', content: 'x'.repeat(16_384) }), [])
  assert.match(steps({ type: 'type', content: 'x'.repeat(16_385) })[0], /larger than 16 KiB/)
  assert.match(steps(...Array.from({ length: 257 }, () => ({ type: 'paste' })))[0], /more than 256 steps/)
  const fields = Array.from({ length: 129 }, (_, index) => field({ id: `f${index}`, name: `n${index}`, type: 'text' }))
  assert.match(sources.macroProblems(macro({ fields }))[0], /more than 128 inputs/)
})

// @covers terminal-workflows: A workflow template that cannot be saved keeps its edits
test('text the server refuses is held back, and a description stays on one line', () => {
  const template = sources.emptyTemplate(1, '')
  assert.equal(sources.oneLine('one\r\ntwo\tthree'), 'one two three')
  assert.match(sources.templateProblems({ ...template, description: 'one\ntwo' })[0], /description must be one line/)
  assert.match(sources.templateProblems({ ...template, openingPrompt: 'a\u0007' })[0], /control character/)
  assert.deepEqual(sources.templateProblems({ ...template, openingPrompt: 'a\n\tb' }), [])
})

const step = (id, title = id, prompt = '') => ({ id, title, prompt, icon: '', after: [] })
const templates = (revision, steps) => ({
  revision, cursor: String(revision), categories: [],
  templates: [{ id: 't1', name: 'Flow', description: '', category: '', openingPrompt: '', steps }],
})

// @covers terminal-workflows: Workflow templates save as they change
test('a step added and moved during its save keeps its row and is stored once', async () => {
  let stored = templates(1, [step('s1'), { ...step('s2'), after: ['s1'] }])
  let minted = 0
  let release
  let gate
  const source = sources.createWorkflowLibrarySource({
    replaceTemplates: async (input, _categories, { expectedRevision }) => {
      await gate
      const known = new Set(stored.templates[0].steps.map(({ id }) => id))
      const names = new Map()
      const steps = input[0].steps.map((given, index) => {
        const id = known.has(given.id) ? given.id : `server-${++minted}`
        names.set(given.id ?? `at-${index}`, id)
        return { ...given, id }
      })
      stored = templates(expectedRevision + 1, steps.map((given, index) => ({
        ...given, after: given.after?.map((name) => names.get(name)) ?? (index === 0 ? [] : [steps[index - 1].id]),
      })))
      return stored
    },
    templates: async () => stored,
    onTemplatesChanged: () => () => {},
  })
  const store = new sources.LibraryAutosave(source)
  store.receive(stored)
  const change = (update) => store.edit((draft) => ({ ...draft, items: draft.items.map(update) }), 'leave')
  const reshape = (template, outline, added) => {
    const steps = new Map([...template.steps, ...(added ? [added] : [])].map((one) => [one.key, one]))
    return { ...template, outline, steps: sources.outlineKeys(outline).map((key) => steps.get(key)), shapeChanged: true }
  }
  const added = sources.emptyStep(3)
  change((template) => reshape(template, sources.addAtEnd(template.outline, added.key), added))
  gate = new Promise((resolve) => { release = resolve })
  store.commit()
  // Named, and moved up, before the server has answered.
  change((template) => ({ ...template, steps: template.steps.map((one) => (one.key === added.key ? { ...one, title: 'Named' } : one)) }))
  change((template) => reshape(template, sources.moveWithinTrack(template.outline, added.key, -1)))
  gate = undefined
  release()
  assert.equal(await store.flush(), true)

  const shown = store.snapshot().draft.items[0].steps
  assert.deepEqual(shown.map(({ key, id, title }) => [key, id, title]), [['s1', 's1', 's1'], [added.key, 'server-1', 'Named'], ['s2', 's2', 's2']])
  assert.deepEqual(stored.templates[0].steps.map(({ id, title }) => [id, title]), [['s1', 's1'], ['server-1', 'Named'], ['s2', 's2']])
  assert.equal(minted, 1)
})
