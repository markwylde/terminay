import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// cross-spawn below 7.1.0 lets a Windows batch-file argument escape into cmd.exe
// (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh). The Terminay Server spawns local
// connected MCP servers through it, via @modelcontextprotocol/sdk's stdio transport.
const FLOOR = [7, 1, 0]
const LOCKFILE = new URL('../package-lock.json', import.meta.url)

// Match by package name, so an npm alias (`"x": "npm:cross-spawn@..."`) is caught
// and a `node_modules/cross-spawn` key aliased to another package is not.
function isCrossSpawnEntry(key, entry) {
  if (!key.startsWith('node_modules/') && !key.includes('/node_modules/')) return false
  const installedAs = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)
  return (entry.name ?? installedAs) === 'cross-spawn'
}

function belowFloor(version) {
  if (typeof version !== 'string') return true
  const match = /^(\d+)\.(\d+)\.(\d+)(-[^+]*)?/.exec(version)
  if (!match) return true
  const parts = match.slice(1, 4).map(Number)
  for (let index = 0; index < FLOOR.length; index += 1) {
    if (parts[index] !== FLOOR[index]) return parts[index] < FLOOR[index]
  }
  // A prerelease of the floor itself (7.1.0-rc.1) orders below 7.1.0.
  return match[4] !== undefined
}

// @covers mcp-app-gateway: A local server's arguments reach it as literal text
test('every cross-spawn in the lockfile is 7.1.0 or later', async () => {
  const lock = JSON.parse(await readFile(LOCKFILE, 'utf8'))
  const entries = Object.entries(lock.packages).filter(([key, entry]) => isCrossSpawnEntry(key, entry))
  assert.ok(entries.length > 0, 'package-lock.json resolves no cross-spawn')
  const vulnerable = entries
    .filter(([, entry]) => belowFloor(entry.version))
    .map(([key, entry]) => `${key}@${entry.version ?? '(no version)'}`)
  assert.deepEqual(vulnerable, [], `cross-spawn below ${FLOOR.join('.')}: ${vulnerable.join(', ')}`)
})

test('the floor check reads versions numerically, including prereleases', () => {
  assert.equal(belowFloor('7.0.6'), true)
  assert.equal(belowFloor('6.0.6'), true)
  assert.equal(belowFloor('7.1.0-rc.1'), true)
  assert.equal(belowFloor(undefined), true)
  assert.equal(belowFloor('7.1.0'), false)
  assert.equal(belowFloor('7.1.2+build.5'), false)
  assert.equal(belowFloor('7.10.0'), false)
  assert.equal(belowFloor('8.0.0'), false)
})

test('the floor check finds cross-spawn by package name, not by key', () => {
  assert.equal(isCrossSpawnEntry('node_modules/cross-spawn', {}), true)
  assert.equal(isCrossSpawnEntry('node_modules/a/node_modules/cross-spawn', {}), true)
  assert.equal(isCrossSpawnEntry('node_modules/cross-spawn-7', { name: 'cross-spawn' }), true)
  assert.equal(isCrossSpawnEntry('node_modules/cross-spawn', { name: 'other' }), false)
  assert.equal(isCrossSpawnEntry('node_modules/@malept/cross-spawn-promise', {}), false)
  assert.equal(isCrossSpawnEntry('packages/cross-spawn', {}), false)
})
