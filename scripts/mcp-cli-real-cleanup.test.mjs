import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readlink, realpath, rm, symlink } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { reapProcessesInside, removeWorkDirectory } from './mcp-cli-real-cleanup.mjs'

// Other processes' cwd links can be hidden (hidepid, sandboxed runners) even
// when /proc exists, so probe one of our own children before relying on it.
const hasProcessTable = await canInspectChildren()

async function canInspectChildren() {
  if (!existsSync('/proc/self/cwd')) return false
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { cwd: tmpdir(), stdio: 'ignore' })
  try {
    return (await readlink(`/proc/${child.pid}/cwd`)) === (await realpath(tmpdir()))
  } catch {
    return false
  } finally {
    child.kill('SIGKILL')
  }
}

// Stands in for agy's detached child: it outlives `spawnSync` and keeps
// writing under agy-probe-home/.gemini/antigravity-cli while cleanup runs.
const lateWriter = `
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const target = process.argv[1]
let n = 0
process.stdout.write('writing\\n')
for (;;) {
  try {
    mkdirSync(target, { recursive: true })
    writeFileSync(join(target, 'flush-' + (n++ % 64)), 'x')
  } catch {}
}
`

async function startLateWriter(target, cwd) {
  await mkdir(target, { recursive: true })
  const child = spawn(process.execPath, ['-e', lateWriter, target], {
    cwd,
    detached: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.stdout.once('data', resolve)
  })
  return child
}

function exited(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise((resolve) => child.once('exit', resolve))
}

function stop(child) {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
}

async function scratch() {
  return mkdtemp(join(tmpdir(), 'terminay-real-mcp-clients-'))
}

async function forceRemove(directory) {
  await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
}

// @covers mcp-server: Provider compatibility results come from their assertions
test('cleanup removes the work directory while an orphaned agy child keeps writing in the probe home', {
  skip: !hasProcessTable && 'needs /proc to find the late writer',
}, async () => {
  const workDirectory = await scratch()
  const probeHome = join(workDirectory, 'agy-probe-home')
  const writer = await startLateWriter(join(probeHome, '.gemini', 'antigravity-cli'), probeHome)
  const warnings = []
  try {
    await removeWorkDirectory(workDirectory, { warn: (message) => warnings.push(message) })
    assert.equal(existsSync(workDirectory), false)
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], new RegExp(`ended processes still inside .*${writer.pid} \\(`, 'u'))
    await exited(writer)
    assert.equal(writer.signalCode, 'SIGKILL')
  } finally {
    stop(writer)
    await exited(writer)
    await forceRemove(workDirectory)
  }
})

test('cleanup leaves processes in a sibling directory that shares the path prefix alone', {
  skip: !hasProcessTable && 'needs /proc to find processes',
}, async () => {
  const workDirectory = await scratch()
  const sibling = `${workDirectory}-other`
  const writer = await startLateWriter(join(sibling, 'out'), sibling)
  const warnings = []
  try {
    await removeWorkDirectory(workDirectory, { warn: (message) => warnings.push(message) })
    assert.deepEqual(warnings, [])
    assert.equal(existsSync(workDirectory), false)
    assert.equal(writer.exitCode, null)
    assert.equal(writer.signalCode, null)
    process.kill(writer.pid, 0)
  } finally {
    stop(writer)
    await exited(writer)
    await forceRemove(sibling)
    await forceRemove(workDirectory)
  }
})

// @covers mcp-server: Provider compatibility results come from their assertions
test('cleanup that cannot remove the directory warns with the directory and error instead of throwing', async () => {
  const workDirectory = await scratch()
  const warnings = []
  try {
    await removeWorkDirectory(workDirectory, {
      warn: (message) => warnings.push(message),
      remove: async () => {
        throw Object.assign(new Error(`ENOTEMPTY: directory not empty, rmdir '${workDirectory}/x'`), { code: 'ENOTEMPTY' })
      },
    })
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /could not remove/u)
    assert.ok(warnings[0].includes(workDirectory))
    assert.match(warnings[0], /ENOTEMPTY/u)
  } finally {
    await forceRemove(workDirectory)
  }
})

test('cleanup passes bounded retries to the removal', async () => {
  const workDirectory = await scratch()
  const calls = []
  try {
    await removeWorkDirectory(workDirectory, { remove: async (...args) => { calls.push(args) } })
    assert.deepEqual(calls, [[workDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }]])
  } finally {
    await forceRemove(workDirectory)
  }
})

test('cleanup still removes the directory when the process table cannot be read', async () => {
  const workDirectory = await scratch()
  await mkdir(join(workDirectory, 'agy-probe-home', '.gemini'), { recursive: true })
  const warnings = []
  try {
    await removeWorkDirectory(workDirectory, {
      warn: (message) => warnings.push(message),
      procRoot: join(workDirectory, 'no-such-proc'),
    })
    assert.deepEqual(warnings, [])
    assert.equal(existsSync(workDirectory), false)
  } finally {
    await forceRemove(workDirectory)
  }
})

test('reaping refuses the filesystem root and the temp root', async () => {
  // Calls the reaper directly, never removal, so a broken guard cannot delete
  // anything. The fake process table means it cannot signal anything either.
  const procRoot = join(tmpdir(), 'terminay-no-such-proc')
  await assert.rejects(reapProcessesInside(tmpdir(), procRoot), /refusing to end processes/u)
  await assert.rejects(reapProcessesInside('/', procRoot), /refusing to end processes/u)
  await assert.rejects(reapProcessesInside(homedir(), procRoot), /refusing to end processes/u)
})

test('cleanup refuses to remove the temp root, the filesystem root or home', async () => {
  const removed = []
  const warnings = []
  for (const directory of [tmpdir(), '/', homedir()]) {
    await removeWorkDirectory(directory, {
      warn: (message) => warnings.push(message),
      remove: async (path) => { removed.push(path) },
      procRoot: join(tmpdir(), 'terminay-no-such-proc'),
    })
  }
  assert.deepEqual(removed, [])
  assert.equal(warnings.length, 3)
  for (const warning of warnings) assert.match(warning, /refusing to clean up/u)
})

test('cleanup ends a process that runs elsewhere but holds a file open inside the work directory', {
  skip: !hasProcessTable && 'needs /proc to find processes',
}, async () => {
  const workDirectory = await scratch()
  const held = join(workDirectory, 'agy-probe-home', 'held.log')
  await mkdir(join(workDirectory, 'agy-probe-home'), { recursive: true })
  const holder = spawn(process.execPath, ['-e', `
    const fd = require('node:fs').openSync(process.argv[1], 'a')
    process.stdout.write('holding\\n')
    setInterval(() => require('node:fs').writeSync(fd, 'x'), 5)
  `, held], { cwd: tmpdir(), detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
  await new Promise((resolve, reject) => {
    holder.once('error', reject)
    holder.stdout.once('data', resolve)
  })
  const warnings = []
  try {
    await removeWorkDirectory(workDirectory, { warn: (message) => warnings.push(message) })
    await exited(holder)
    assert.equal(holder.signalCode, 'SIGKILL')
    assert.equal(existsSync(workDirectory), false)
    assert.equal(warnings.length, 1)
    assert.ok(warnings[0].includes(String(holder.pid)))
  } finally {
    stop(holder)
    await exited(holder)
    await forceRemove(workDirectory)
  }
})

test('cleanup skips a process it cannot inspect or signal and still removes the directory', async () => {
  const workDirectory = await scratch()
  // A fake process table: one entry with no links, and one whose cwd points
  // inside the work directory but whose PID is above any possible pid_max
  // (2^22), so no real process has it and SIGKILL fails with ESRCH.
  const procRoot = await mkdtemp(join(tmpdir(), 'terminay-fake-proc-'))
  await mkdir(join(procRoot, '2147483645'))
  await mkdir(join(procRoot, '2147483646', 'fd'), { recursive: true })
  await symlink(workDirectory, join(procRoot, '2147483646', 'cwd'))
  const warnings = []
  try {
    await removeWorkDirectory(workDirectory, { warn: (message) => warnings.push(message), procRoot })
    assert.deepEqual(warnings, [])
    assert.equal(existsSync(workDirectory), false)
  } finally {
    await forceRemove(procRoot)
    await forceRemove(workDirectory)
  }
})

// @covers mcp-server: Provider compatibility results come from their assertions
test('an assertion failure still fails the run when cleanup cannot finish', async () => {
  const workDirectory = await scratch()
  const run = async () => {
    try {
      assert.equal('missing', 'inherited', 'agy did not pass the terminal environment')
    } finally {
      await removeWorkDirectory(workDirectory, {
        warn: () => {},
        remove: async () => { throw new Error('ENOTEMPTY') },
      })
    }
  }
  try {
    await assert.rejects(run, (error) => {
      assert.equal(error.code, 'ERR_ASSERTION')
      assert.match(error.message, /agy did not pass the terminal environment/u)
      return true
    })
  } finally {
    await forceRemove(workDirectory)
  }
})
