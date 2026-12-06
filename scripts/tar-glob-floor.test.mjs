import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// tar below 8.0.2 and glob below 14.0.6 carry the advisories #785 cleared
// (ADR-0185). tar extracts untrusted package tarballs in the extension
// installer; glob runs in the packaging tool chain.
const FLOORS = { tar: [8, 0, 2], glob: [14, 0, 6] }
const LOCKFILE = new URL('../package-lock.json', import.meta.url)

// Match by package name, so an npm alias is caught and a key aliased to
// another package is not.
export function packageNameOf(key, entry) {
  if (!key.startsWith('node_modules/') && !key.includes('/node_modules/')) return undefined
  const installedAs = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)
  return entry.name ?? installedAs
}

export function belowFloor(version, floor) {
  if (typeof version !== 'string') return true
  const match = /^(\d+)\.(\d+)\.(\d+)(-[^+]*)?/.exec(version)
  if (!match) return true
  const parts = match.slice(1, 4).map(Number)
  for (let index = 0; index < floor.length; index += 1) {
    if (parts[index] !== floor[index]) return parts[index] < floor[index]
  }
  return match[4] !== undefined
}

export function vulnerableEntries(lock) {
  const found = { tar: [], glob: [] }
  const vulnerable = []
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    const name = packageNameOf(key, entry)
    if (!(name in FLOORS)) continue
    found[name].push(key)
    if (belowFloor(entry.version, FLOORS[name])) vulnerable.push(`${key}@${entry.version ?? '(no version)'}`)
  }
  return { found, vulnerable }
}

test('every tar is 8.0.2 or later and every glob 14.0.6 or later', async () => {
  const lock = JSON.parse(await readFile(LOCKFILE, 'utf8'))
  const { found, vulnerable } = vulnerableEntries(lock)
  assert.ok(found.tar.length > 0, 'package-lock.json resolves no tar')
  assert.ok(found.glob.length > 0, 'package-lock.json resolves no glob')
  assert.deepEqual(vulnerable, [], `below the floor: ${vulnerable.join(', ')}`)
})

test('the floor check reads versions numerically, including prereleases', () => {
  assert.equal(belowFloor('7.5.24', FLOORS.tar), true)
  assert.equal(belowFloor('8.0.1', FLOORS.tar), true)
  assert.equal(belowFloor('8.0.2-rc.1', FLOORS.tar), true)
  assert.equal(belowFloor(undefined, FLOORS.tar), true)
  assert.equal(belowFloor('8.0.2', FLOORS.tar), false)
  assert.equal(belowFloor('8.10.0', FLOORS.tar), false)
  assert.equal(belowFloor('7.2.3', FLOORS.glob), true)
  assert.equal(belowFloor('14.0.5', FLOORS.glob), true)
  assert.equal(belowFloor('14.0.7', FLOORS.glob), false)
})

test('the floor check finds tar and glob by package name, not by key', () => {
  const { vulnerable } = vulnerableEntries({
    packages: {
      '': { name: 'root' },
      'node_modules/tar': { version: '8.1.3' },
      'node_modules/a/node_modules/tar': { version: '7.5.24' },
      'node_modules/old-glob': { name: 'glob', version: '7.2.3' },
      'node_modules/glob': { name: 'other', version: '1.0.0' },
      'node_modules/tar-stream': { version: '1.0.0' },
      'packages/tar': { version: '0.0.1' },
    },
  })
  assert.deepEqual(vulnerable.sort(), ['node_modules/a/node_modules/tar@7.5.24', 'node_modules/old-glob@7.2.3'])
})
