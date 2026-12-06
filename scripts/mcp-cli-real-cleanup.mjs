import { readdir, readFile, readlink, realpath, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { parse, resolve, sep } from 'node:path'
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
  const root = await canonical(directory)
  if (await isProtected(root)) {
    warn(`warning: refusing to clean up ${directory}: not a scratch directory`)
    return
  }
  try {
    const ended = await reapProcessesInside(directory, procRoot)
    if (ended.length > 0) {
      warn(`warning: ended processes still inside ${directory}: ${ended.map(({ pid, command }) => `${pid} (${command})`).join(', ')}`)
    }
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
 * left, and returns the processes it ended. Without a readable process table
 * this does nothing. It refuses the filesystem root, home and temp root.
 */
export async function reapProcessesInside(directory, procRoot = '/proc') {
  const root = await canonical(directory)
  if (await isProtected(root)) {
    throw new Error(`refusing to end processes under ${root}`)
  }
  const ended = new Map()
  for (let round = 0; round < MAX_REAP_ROUNDS; round += 1) {
    const matches = await processesInside(root, procRoot)
    if (matches.length === 0) return [...ended.values()]
    for (const pid of matches) {
      const command = await readFile(`${procRoot}/${pid}/cmdline`, 'utf8')
        .then((text) => text.split('\0').filter(Boolean).join(' ').slice(0, 200) || '?')
        .catch(() => '?')
      try {
        process.kill(pid, 'SIGKILL')
        if (!ended.has(pid)) ended.set(pid, { pid, command })
      } catch {
        // Already gone, or not ours to signal.
      }
    }
    await delay(50)
  }
  return [...ended.values()]
}

async function canonical(path) {
  return realpath(path).catch(() => resolve(path))
}

/** A filesystem root, the home directory and the temp root are never scratch. */
async function isProtected(root) {
  if (parse(root).root === root) return true
  const homes = [process.env.HOME]
  try {
    homes.push(homedir())
  } catch {
    // No home directory can be determined.
  }
  const guarded = new Set()
  for (const path of [tmpdir(), ...homes]) {
    if (!path) continue
    guarded.add(resolve(path))
    guarded.add(await canonical(path))
  }
  return guarded.has(root)
}

async function processesInside(root, procRoot) {
  const entries = await readdir(procRoot).catch(() => [])
  const matches = []
  for (const entry of entries) {
    if (!/^\d+$/u.test(entry)) continue
    const pid = Number(entry)
    if (pid <= 1 || pid === process.pid) continue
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
