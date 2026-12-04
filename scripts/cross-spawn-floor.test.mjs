import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

// cross-spawn below 7.1.0 lets a Windows batch-file argument escape into cmd.exe
// (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh). The Terminay Server spawns local
// connected MCP servers through it, via @modelcontextprotocol/sdk's stdio transport.
const FLOOR = [7, 1, 0]

function isCrossSpawnEntry(key) {
  return key === 'node_modules/cross-spawn' || key.endsWith('/node_modules/cross-spawn')
}

function belowFloor(version) {
  const parts = version.split(/[.+-]/, 3).map(Number)
  for (let index = 0; index < FLOOR.length; index += 1) {
    if (parts[index] !== FLOOR[index]) return parts[index] < FLOOR[index]
  }
  return false
}

test('every cross-spawn in the lockfile is 7.1.0 or later', async () => {
  const lock = JSON.parse(await readFile(join(process.cwd(), 'package-lock.json'), 'utf8'))
  const entries = Object.entries(lock.packages).filter(([key]) => isCrossSpawnEntry(key))
  assert.ok(entries.length > 0, 'package-lock.json resolves no cross-spawn')
  const vulnerable = entries
    .filter(([, entry]) => belowFloor(entry.version))
    .map(([key, entry]) => `${key}@${entry.version}`)
  assert.deepEqual(vulnerable, [], `cross-spawn below ${FLOOR.join('.')}: ${vulnerable.join(', ')}`)
})

test('the floor check reads versions numerically and ignores look-alike packages', () => {
  assert.equal(belowFloor('7.0.6'), true)
  assert.equal(belowFloor('6.0.6'), true)
  assert.equal(belowFloor('7.1.0'), false)
  assert.equal(belowFloor('7.10.0'), false)
  assert.equal(belowFloor('8.0.0'), false)
  assert.equal(isCrossSpawnEntry('node_modules/a/node_modules/cross-spawn'), true)
  assert.equal(isCrossSpawnEntry('node_modules/@malept/cross-spawn-promise'), false)
})
