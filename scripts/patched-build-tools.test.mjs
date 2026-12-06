import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

// rimraf@2.6.3 and @electron/asar@3.4.1 run only while packaging (the Squirrel
// chain is Windows-only), so no pull-request lane exercises their glob@14
// patches. This runs the patched copies directly (ADR-0185).
const require = createRequire(import.meta.url)
const rimraf = require('rimraf')
const asar = require('@electron/asar')

async function tree(t) {
  const root = await mkdtemp(join(tmpdir(), 'patched-build-tools-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const path of ['keep/a.txt', 'drop/b.log', 'drop/nested/c.log', 'z.txt', 'm/y.txt']) {
    await mkdir(join(root, path, '..'), { recursive: true })
    await writeFile(join(root, path), path)
  }
  return root
}

test('the installed rimraf is the patched 2.6.3', () => {
  assert.equal(require('rimraf/package.json').version, '2.6.3')
})

test('patched rimraf deletes glob matches asynchronously', async (t) => {
  const root = await tree(t)
  await new Promise((resolve, reject) =>
    rimraf(join(root, 'drop', '**', '*.log'), (error) => (error ? reject(error) : resolve())),
  )
  assert.equal(existsSync(join(root, 'drop/b.log')), false)
  assert.equal(existsSync(join(root, 'drop/nested/c.log')), false)
  assert.equal(existsSync(join(root, 'keep/a.txt')), true)
})

test('patched rimraf deletes glob matches synchronously', async (t) => {
  const root = await tree(t)
  rimraf.sync(join(root, '*', '*.log'))
  assert.equal(existsSync(join(root, 'drop/b.log')), false)
  assert.equal(existsSync(join(root, 'drop/nested/c.log')), true)
  rimraf.sync(join(root, 'drop'))
  assert.equal(existsSync(join(root, 'drop')), false)
  assert.equal(existsSync(join(root, 'keep/a.txt')), true)
})

test('patched asar packs a directory with its entries sorted', async (t) => {
  const root = await tree(t)
  const archive = join(root, '..', `${root.split(/[\\/]/).pop()}.asar`)
  t.after(() => rm(archive, { force: true }))
  await asar.createPackage(root, archive)
  const entries = asar.listPackage(archive)
  assert.deepEqual(entries, [...entries].sort())
  for (const path of ['/keep/a.txt', '/drop/nested/c.log', '/z.txt', '/m/y.txt']) {
    assert.ok(entries.includes(path.replaceAll('/', process.platform === 'win32' ? '\\' : '/')), path)
  }
  assert.equal(asar.extractFile(archive, 'm/y.txt').toString(), 'm/y.txt')
})
