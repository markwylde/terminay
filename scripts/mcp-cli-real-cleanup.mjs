import { readdir, readlink, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const MAX_REAP_ROUNDS = 10

/**
 * Removes the compatibility test's scratch directory without letting cleanup
 * decide the run's result. A client (agy) can leave children that keep writing
 * there after it exits, so they are ended first; removal is retried; anything
 * still in the way becomes a warning, never an exception.
 */
export async function removeWorkDirectory(directory, {
  warn = (message) => process.stderr.write(`${message}\n`),
  remove = rm,
  retryDelay = 100,
  procRoot = '/proc',
} = {}) {
  try {
    await reapProcessesInside(directory, procRoot)
  } catch (error) {
    warn(`warning: could not end processes inside ${directory}: ${describe(error)}`)
  }
  try {
    await remove(directory, { recursive: true, force: true, maxRetries: 5, retryDelay })
  } catch (error) {
    warn(`warning: could not remove ${directory}: ${describe(error)}`)
  }
}

/**
 * Sends SIGKILL to every process, other than this one and PID 1, whose working
 * directory or any open file lies inside `directory`, rescanning until none is
 * left. Without a readable process table this does nothing.
 */
export async function reapProcessesInside(directory, procRoot = '/proc') {
  const root = await realpath(directory).catch(() => resolve(directory))
  if (root === sep || root === resolve(tmpdir())) {
    throw new Error(`refusing to end processes under ${root}`)
  }
  const ended = []
  for (let round = 0; round < MAX_REAP_ROUNDS; round += 1) {
    const matches = await processesInside(root, procRoot)
    if (matches.length === 0) return ended
    for (const pid of matches) {
      try {
        process.kill(pid, 'SIGKILL')
        ended.push(pid)
      } catch {
        // Already gone, or not ours to signal.
      }
    }
    await delay(50)
  }
  return ended
}

async function processesInside(root, procRoot) {
  const entries = await readdir(procRoot).catch(() => [])
  const matches = []
  for (const entry of entries) {
    if (!/^\d+$/u.test(entry)) continue
    const pid = Number(entry)
    if (pid === process.pid || pid === 1) continue
    if (await processTouches(`${procRoot}/${entry}`, root)) matches.push(pid)
  }
  return matches
}

async function processTouches(processDirectory, root) {
  const cwd = await readlink(`${processDirectory}/cwd`).catch(() => null)
  if (isInside(cwd, root)) return true
  const descriptors = await readdir(`${processDirectory}/fd`).catch(() => [])
  for (const descriptor of descriptors) {
    const target = await readlink(`${processDirectory}/fd/${descriptor}`).catch(() => null)
    if (isInside(target, root)) return true
  }
  return false
}

function isInside(path, root) {
  if (typeof path !== 'string') return false
  const cleaned = path.endsWith(' (deleted)') ? path.slice(0, -' (deleted)'.length) : path
  return cleaned === root || cleaned.startsWith(`${root}${sep}`)
}

function describe(error) {
  return error instanceof Error ? error.message : String(error)
}
