import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const directory = await mkdtemp(join(tmpdir(), 'terminay-git-pane-sync-'))
const output = join(directory, 'git-pane-sync.mjs')
await build({
  bundle: true,
  stdin: {
    contents: `
      export { applyGitWorkspaceRefresh } from './src/workspace/useFileExplorerController.ts'
      export { createGitPaneSyncLog, isFreshGitPaneSync, rootLoadTrigger } from './src/workspace/gitPaneSyncLog.ts'
      export { createGitListingMemory } from './src/workspace/gitListingMemory.ts'
    `,
    loader: 'ts',
    resolveDir: process.cwd(),
  },
  format: 'esm',
  logLevel: 'silent',
  outfile: output,
  platform: 'node',
})
const { applyGitWorkspaceRefresh, createGitListingMemory, createGitPaneSyncLog, isFreshGitPaneSync, rootLoadTrigger } = await import(
  pathToFileURL(output).href
)

test.after(() => rm(directory, { force: true, recursive: true }))

const PREFIX = '[terminay] git.pane.sync '

function harness({ fail = false, current = true, changed = true } = {}) {
  const state = { fail, current, changed }
  const requests = []
  const lines = []
  const log = createGitPaneSyncLog((line) => lines.push(line))
  const gitClient = {
    async list(request) {
      requests.push(request)
      if (state.fail) throw new Error('git.worktrees.list failed')
      return { defaultBranch: null, repositoryRoot: null, state: 'not-a-repository', worktrees: [] }
    },
  }
  const refresh = (trigger, worktreeId) =>
    applyGitWorkspaceRefresh({
      gitClient,
      project: { id: 'project-a', rootFolder: '/workspace/repo' },
      ...(worktreeId === undefined ? {} : { worktreeId }),
      sync: { trigger, log },
      isCurrent: () => state.current,
      publish: () => state.changed,
      preserveLastProjection: () => undefined,
      onOperationError: () => '',
      onOperationSucceeded: () => undefined,
    })
  const records = () => lines.map((line) => JSON.parse(line.slice(PREFIX.length)))
  return { state, requests, lines, refresh, records }
}

// @covers git-worktrees-and-quick-push: Explicit refresh and root change are measured
test('only a root change and an explicit refresh ask the server to measure', async () => {
  const { requests, refresh } = harness()
  const triggers = ['event', 'resync', 'directory', 'action', 'mount', 'root', 'refresh']
  for (const trigger of triggers) await refresh(trigger, 'worktree-a')

  const asked = Object.fromEntries(triggers.map((trigger, index) => [trigger, requests[index]]))
  // A mount is answered from the server's watched cache, like an event.
  for (const trigger of ['event', 'resync', 'directory', 'action', 'mount']) {
    assert.equal(isFreshGitPaneSync(trigger), false)
    assert.deepEqual(asked[trigger], { projectId: 'project-a', worktreeId: 'worktree-a' }, trigger)
  }
  // A measured listing covers every worktree, so it names none.
  for (const trigger of ['root', 'refresh']) {
    assert.equal(isFreshGitPaneSync(trigger), true)
    assert.deepEqual(asked[trigger], { projectId: 'project-a', fresh: true }, trigger)
  }
})

// @covers local-desktop-diagnostics: Git pane synchronisation is recorded
test('an applied synchronisation is recorded with its trigger, scope, and size', async () => {
  const { lines, refresh, records } = harness()
  await refresh('event', 'worktree-a')
  await refresh('refresh', 'worktree-a')

  assert.equal(lines.length, 2)
  for (const line of lines) assert.equal(line.startsWith(PREFIX), true)
  const [scoped, fresh] = records()
  assert.deepEqual(
    { ...scoped, durationMs: 0 },
    { trigger: 'event', scoped: true, outcome: 'applied', worktrees: 0, durationMs: 0, unchangedSince: 0 },
  )
  assert.equal(typeof scoped.durationMs, 'number')
  assert.equal(fresh.trigger, 'refresh')
  assert.equal(fresh.scoped, false)
})

test('synchronisations that change nothing are silent, and counted onto the next record', async () => {
  const { state, lines, refresh, records } = harness({ changed: false })
  for (let index = 0; index < 10; index += 1) await refresh('event')
  assert.deepEqual(lines, [], 'an idle pane writes nothing')

  state.changed = true
  await refresh('event')
  assert.equal(records()[0].unchangedSince, 10)

  await refresh('event')
  assert.equal(records()[1].unchangedSince, 0)
})

// @covers local-desktop-diagnostics: Git pane synchronisation is recorded
test('superseded and failed synchronisations are recorded as such', async () => {
  const { state, refresh, records } = harness({ current: false })
  await refresh('event')
  state.fail = true
  await refresh('event')
  state.current = true
  await refresh('resync')

  assert.deepEqual(
    records().map(({ trigger, outcome, worktrees }) => ({ trigger, outcome, worktrees })),
    [
      { trigger: 'event', outcome: 'superseded', worktrees: 0 },
      { trigger: 'event', outcome: 'superseded', worktrees: null },
      { trigger: 'resync', outcome: 'failed', worktrees: null },
    ],
  )
})

// @covers local-desktop-diagnostics: Git pane synchronisation is recorded
test('a record carries no project id, path, branch, or worktree id', async () => {
  const { lines, refresh } = harness()
  await refresh('event', 'worktree-a')
  await refresh('root')
  const text = lines.join('\n')
  for (const value of ['project-a', '/workspace', 'worktree-a', 'repo'])
    assert.equal(text.includes(value), false, value)
  assert.deepEqual(
    Object.keys(JSON.parse(lines[0].slice(PREFIX.length))).sort(),
    ['durationMs', 'outcome', 'scoped', 'trigger', 'unchangedSince', 'worktrees'],
  )
})

test('every Git pane refresh names what raised it, and the reload control measures Git', async () => {
  const controller = await readFile('src/workspace/useFileExplorerController.ts', 'utf8')
  const app = await readFile('src/App.tsx', 'utf8')

  for (const trigger of ['directory', 'event', 'resync'])
    assert.match(
      controller,
      new RegExp(`refreshGitStatusesForRoot\\([^;]*?'${trigger}',?\\s*\\)`, 'u'),
      `no refresh is raised as ${trigger}`,
    )
  // Loading the root is a mount or a root change, as rootLoadTrigger decides.
  assert.match(controller, /const trigger = rootLoadTrigger\(\s*lastLoadedRootRef\.current,\s*project\.rootFolder,?\s*\)/u)
  assert.match(controller, /refreshGitStatusesForRoot\(\s*project\.rootFolder,\s*true,\s*undefined,\s*trigger,?\s*\)/u)
  assert.match(controller, /trigger: GitPaneSyncTrigger = 'action'/u)
  // The renderer reports through the console main already observes: it has
  // no diagnostics channel of its own.
  assert.doesNotMatch(await readFile('src/workspace/gitPaneSyncLog.ts', 'utf8'), /window\.terminay|ipc/iu)

  const reload = app.match(/onClick=\{\(\) => \{\s*refreshFileExplorerTree\(\);[\s\S]*?\}\}\s*aria-label="Reload explorer"/u)?.[0] ?? ''
  assert.match(reload, /refreshGitStatusesForRoot\([^;]*?'refresh',?\s*\)/u)
  assert.equal(
    [...app.matchAll(/refreshGitStatusesForRoot\([^;]*?'root'\)/gu)].length,
    2,
    'both root-change paths in App raise a measured refresh',
  )
})

test('loading a root is a root change only when a different root was loaded before', () => {
  // The first load of a mounted workspace, on connect or first show.
  assert.equal(rootLoadTrigger(undefined, '/repo'), 'mount')
  // The root-load effect re-running for another dependency, or a remount.
  assert.equal(rootLoadTrigger('/repo', '/repo'), 'mount')
  // A different root, given directly.
  assert.equal(rootLoadTrigger('/repo', '/other'), 'root')
  // The root went empty and then a different one arrived: the last loaded
  // root is still '/repo', so this is a change.
  assert.equal(rootLoadTrigger('/repo', '/other'), 'root')
  // The root went empty and came back to the same one.
  assert.equal(rootLoadTrigger('/repo', '/repo'), 'mount')
  // A project that was still being created loads its root for the first time.
  assert.equal(rootLoadTrigger(undefined, '/new-project'), 'mount')
  assert.equal(rootLoadTrigger('', '/repo'), 'mount')
})

test('the root-load effect remembers only roots it actually loaded', async () => {
  const controller = await readFile('src/workspace/useFileExplorerController.ts', 'utf8')
  const effect = controller.match(/recordBootstrapDiagnostic\('explorer\.root-load'\);[\s\S]*?\n\t\t\}/u)?.[0] ?? ''
  assert.match(effect, /lastLoadedRootRef\.current = project\.rootFolder;/u, 'set where a root is loaded')
  assert.equal(
    [...controller.matchAll(/lastLoadedRootRef\.current =/gu)].length,
    1,
    'an empty root, or a project not yet ready, never overwrites it',
  )
})

/** A folder shown for the first time starts from what the window remembers,
 * and its first refresh settles it: a failure keeps it, a listing replaces it. */
function seededRefresh({ fail }) {
  const memory = createGitListingMemory()
  const seed = {
    referencesByPath: new Map(),
    statuses: { '/workspace/alpha/work.txt': 'modified' },
    worktrees: { gitAvailable: true, repoRoot: '/workspace/repo', defaultBranch: 'main', worktrees: [{ path: '/workspace/alpha' }] },
  }
  memory.remember('project-a', '/workspace/repo', seed)
  const shown = { listing: memory.recall('project-a', '/workspace/repo') }
  const calls = { preserved: 0, errors: 0 }
  const run = applyGitWorkspaceRefresh({
    gitClient: {
      async list() {
        if (fail) throw new Error('git.worktrees.list failed')
        return { defaultBranch: null, repositoryRoot: null, state: 'not-a-repository', worktrees: [] }
      },
    },
    project: { id: 'project-a', rootFolder: '/workspace/alpha' },
    isCurrent: () => true,
    publish: (projection) => {
      shown.listing = projection
      memory.remember('project-a', '/workspace/repo', projection)
    },
    preserveLastProjection: () => {
      calls.preserved += 1
    },
    onOperationError: () => {
      calls.errors += 1
      return ''
    },
    onOperationSucceeded: () => undefined,
  })
  return { memory, seed, shown, calls, run }
}

test('a failed first listing keeps the listing a folder started from, and reports the failure', async () => {
  const { memory, seed, shown, calls, run } = seededRefresh({ fail: true })
  await run
  assert.equal(shown.listing, seed)
  assert.equal(memory.recall('project-a', '/workspace/repo'), seed)
  assert.deepEqual(calls, { preserved: 1, errors: 1 })
})

test('a first listing with no worktrees replaces the listing a folder started from', async () => {
  const { memory, seed, shown, calls, run } = seededRefresh({ fail: false })
  await run
  assert.notEqual(shown.listing, seed)
  assert.deepEqual(shown.listing.worktrees.worktrees, [])
  assert.deepEqual(shown.listing.statuses, {})
  assert.equal(memory.recall('project-a', '/workspace/repo'), shown.listing)
  assert.deepEqual(calls, { preserved: 0, errors: 0 })
})
