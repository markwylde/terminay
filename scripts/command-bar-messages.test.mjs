import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'

// Bot messages in the Command Bar (bot-message-search): the Messages group's
// items, their order after every place, and the highlighted snippet.
const outputDirectory = await mkdtemp(join(tmpdir(), 'terminay-command-bar-messages-'))
const entryPath = join(outputDirectory, 'entry.ts')
const outputPath = join(outputDirectory, 'entry.mjs')
await writeFile(
  entryPath,
  [
    `export * from ${JSON.stringify(join(process.cwd(), 'src/workspace/commandBarMessages.tsx'))}`,
    `export { groupCommandBarItems } from ${JSON.stringify(join(process.cwd(), 'src/workspace/CommandBar.tsx'))}`,
  ].join('\n'),
)
await build({
  bundle: true,
  entryPoints: [entryPath],
  format: 'esm',
  jsx: 'automatic',
  outfile: outputPath,
  platform: 'node',
  target: 'node24',
  logLevel: 'silent',
  nodePaths: [join(process.cwd(), 'node_modules')],
})
const {
  commandBarMessageItems,
  groupCommandBarItems,
  highlightedSnippet,
  messageAuthorLabel,
  refusedCursor,
  searchableMessageText,
  MESSAGES_GROUP,
} = await import(outputPath)
test.after(async () => rm(outputDirectory, { force: true, recursive: true }))

const ada = 'aaaaaaaaaaaa'
const bea = 'bbbbbbbbbbbb'
const now = Date.UTC(2026, 11, 9, 12)
const result = (extra = {}) => ({
  botId: ada,
  messageId: 'c'.repeat(24),
  author: 'bot',
  createdAt: now - 3 * 60 * 60 * 1000,
  snippet: 'please roll back staging',
  matchStart: 7,
  matchLength: 9,
  ...extra,
})
const server = (serverId, label = serverId) => ({
  serverId,
  label,
  botNames: new Map([
    [ada, 'Ada'],
    [bea, 'Bea'],
  ]),
  search: async () => ({ items: [], nextCursor: null }),
})
const noActions = { open() {}, more() {}, retry() {} }

// @covers settings-shortcuts-and-desktop-integration: A message result says where it is
test('a result names who wrote it and in which chat, when, and whether it is a reply', () => {
  const opened = []
  const items = commandBarMessageItems(
    [server('local')],
    new Map([
      [
        'local',
        {
          status: 'ready',
          results: [result(), result({ messageId: 'd'.repeat(24), author: 'user', threadId: 'e'.repeat(24) })],
          next: null,
        },
      ],
    ]),
    { ...noActions, open: (target) => opened.push(target) },
    now,
  )
  assert.deepEqual(
    items.map((item) => [item.group, item.title, item.description]),
    [
      [MESSAGES_GROUP, 'please roll back staging', 'Ada · 3h'],
      [MESSAGES_GROUP, 'please roll back staging', 'You in Ada · 3h · In a thread'],
    ],
  )
  items[1].onSelect()
  assert.deepEqual(opened, [{ serverId: 'local', botId: ada, messageId: 'd'.repeat(24) }])
})

// @covers settings-shortcuts-and-desktop-integration: A message result says where it is
test('another bot is named with the chat it posted in', () => {
  const names = new Map([
    [ada, 'Ada'],
    [bea, 'Bea'],
  ])
  assert.equal(messageAuthorLabel({ botId: ada, author: 'bot', authorBotId: bea }, names), 'Bea in Ada')
  assert.equal(messageAuthorLabel({ botId: ada, author: 'bot' }, names), 'Ada')
  assert.equal(messageAuthorLabel({ botId: ada, author: 'user' }, names), 'You in Ada')
})

// @covers settings-shortcuts-and-desktop-integration: More messages and failed searches
test('more pages and failed servers get their own rows, and servers are named when there are two', () => {
  const asked = []
  const items = commandBarMessageItems(
    [server('one', 'Studio'), server('two', 'Laptop')],
    new Map([
      ['one', { status: 'ready', results: [result()], next: 'cursor' }],
      ['two', { status: 'error', results: [], next: null }],
    ]),
    { open() {}, more: (id) => asked.push(['more', id]), retry: (id) => asked.push(['retry', id]) },
    now,
  )
  assert.deepEqual(
    items.map((item) => [item.title, item.description]),
    [
      ['please roll back staging', 'Ada · 3h · Studio'],
      ['More messages', 'Studio'],
      ['Messages could not be searched on Laptop', 'Search again'],
    ],
  )
  items[1].onSelect()
  items[2].onSelect()
  assert.deepEqual(asked, [
    ['more', 'one'],
    ['retry', 'two'],
  ])
})

test('a server still searching shows nothing yet', () => {
  assert.deepEqual(
    commandBarMessageItems([server('one')], new Map([['one', { status: 'loading', results: [], next: null }]]), noActions, now),
    [],
  )
})

test('the match is drawn as a highlight', () => {
  assert.equal(
    renderToStaticMarkup(highlightedSnippet(result())),
    'please <mark class="macro-launcher-match tds-dark">roll back</mark> staging',
  )
  assert.equal(renderToStaticMarkup(highlightedSnippet(result({ matchLength: 0 }))), 'please roll back staging')
})

// @covers settings-shortcuts-and-desktop-integration: The Command Bar finds bot messages
test('Messages sit after every place group', () => {
  const item = (id, group) => ({ id, group, title: id, description: '', searchText: '', icon: null, onSelect() {} })
  const groups = groupCommandBarItems([
    item('message', MESSAGES_GROUP),
    item('bot', 'Bots'),
    item('automation', 'Automations'),
    item('terminal', 'Terminal'),
    item('project', 'Projects'),
  ])
  assert.deepEqual(
    groups.map((group) => group.group),
    ['Terminal', 'Projects', 'Bots', 'Automations', MESSAGES_GROUP],
  )
})

test('a refused cursor is recognised through the client facade, and only that', () => {
  const wrapped = (code) => Object.assign(new Error('failed'), { cause: Object.assign(new Error('x'), { code }) })
  assert.equal(refusedCursor(wrapped('conflict')), true)
  assert.equal(refusedCursor(wrapped('validation')), true)
  assert.equal(refusedCursor({ code: 'conflict' }), true)
  assert.equal(refusedCursor(wrapped('unavailable')), false)
  assert.equal(refusedCursor(new Error('network')), false)
  assert.equal(refusedCursor(undefined), false)
})

// @covers settings-shortcuts-and-desktop-integration: The Command Bar finds bot messages
test('only two to 256 bytes of trimmed text are searched', () => {
  assert.equal(searchableMessageText(' a '), undefined)
  assert.equal(searchableMessageText('  '), undefined)
  assert.equal(searchableMessageText(' ab '), 'ab')
  assert.equal(searchableMessageText('é'.repeat(128)), 'é'.repeat(128))
  assert.equal(searchableMessageText('é'.repeat(129)), undefined)
})
