import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  applyDependencyPatches,
  installedCopies,
  parsePatch,
  patchTarget,
} from './apply-dependency-patches.mjs'

const ORIGINAL = 'one\ntwo\nthree\nfour\nfive\n'
const PATCHED = 'one\ntwo\nTHREE\nfour\nfive\n'
const PATCH = `--- a/lib/index.js
+++ b/lib/index.js
@@ -1,5 +1,5 @@
 one
 two
-three
+THREE
 four
 five
`

async function fixture(t, { packages, patches }) {
  const root = await mkdtemp(join(tmpdir(), 'dependency-patches-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const lock = { name: 'root', lockfileVersion: 3, packages: { '': { name: 'root' } } }
  for (const [key, { name, version, files = {}, lockOnly = false }] of Object.entries(packages)) {
    lock.packages[key] = { version, ...(key.endsWith(`node_modules/${name}`) ? {} : { name }) }
    if (lockOnly) continue
    await mkdir(join(root, key), { recursive: true })
    await writeFile(join(root, key, 'package.json'), JSON.stringify({ name, version }))
    for (const [path, text] of Object.entries(files)) {
      await mkdir(join(root, key, path, '..'), { recursive: true })
      await writeFile(join(root, key, path), text)
    }
  }
  await writeFile(join(root, 'package-lock.json'), JSON.stringify(lock))
  for (const [path, text] of Object.entries(patches)) {
    await mkdir(join(root, 'patches', path, '..'), { recursive: true })
    await writeFile(join(root, 'patches', path), text)
  }
  return root
}

test('applies a patch to every installed copy of the named version', async (t) => {
  const files = { 'lib/index.js': ORIGINAL }
  const root = await fixture(t, {
    packages: {
      'node_modules/dep': { name: 'dep', version: '1.0.0', files },
      'node_modules/a/node_modules/dep': { name: 'dep', version: '1.0.0', files },
      'node_modules/b/node_modules/dep': { name: 'dep', version: '2.0.0', files },
    },
    patches: { 'dep@1.0.0.patch': PATCH },
  })
  const reports = await applyDependencyPatches({ root })
  assert.deepEqual(reports.map((r) => [r.copy, r.changed]), [
    ['node_modules/a/node_modules/dep', ['lib/index.js']],
    ['node_modules/dep', ['lib/index.js']],
  ])
  assert.equal(await readFile(join(root, 'node_modules/dep/lib/index.js'), 'utf8'), PATCHED)
  assert.equal(await readFile(join(root, 'node_modules/a/node_modules/dep/lib/index.js'), 'utf8'), PATCHED)
  assert.equal(await readFile(join(root, 'node_modules/b/node_modules/dep/lib/index.js'), 'utf8'), ORIGINAL)
})

test('running again leaves a patched file alone', async (t) => {
  const root = await fixture(t, {
    packages: { 'node_modules/dep': { name: 'dep', version: '1.0.0', files: { 'lib/index.js': ORIGINAL } } },
    patches: { 'dep@1.0.0.patch': PATCH },
  })
  await applyDependencyPatches({ root })
  const [again] = await applyDependencyPatches({ root })
  assert.deepEqual(again.changed, [])
  assert.equal(await readFile(join(root, 'node_modules/dep/lib/index.js'), 'utf8'), PATCHED)
})

test('a patch that matches no installed copy fails', async (t) => {
  const root = await fixture(t, {
    packages: {
      'node_modules/dep': { name: 'dep', version: '1.0.1', files: { 'lib/index.js': ORIGINAL } },
      'node_modules/other-platform': { name: 'other-platform', version: '1.0.0', lockOnly: true },
    },
    patches: { 'dep@1.0.0.patch': PATCH },
  })
  await assert.rejects(applyDependencyPatches({ root }), /matches no installed package/)
})

test('a hunk whose context does not match fails and writes nothing', async (t) => {
  const drifted = 'one\ntwo\nthree\nfour\nFIVE\n'
  const root = await fixture(t, {
    packages: {
      'node_modules/dep': {
        name: 'dep',
        version: '1.0.0',
        files: { 'lib/index.js': drifted, 'lib/other.js': ORIGINAL },
      },
    },
    patches: { 'dep@1.0.0.patch': PATCH.replaceAll('lib/index.js', 'lib/other.js') + PATCH },
  })
  await assert.rejects(applyDependencyPatches({ root }), /does not match the installed file/)
  assert.equal(await readFile(join(root, 'node_modules/dep/lib/other.js'), 'utf8'), ORIGINAL)
  assert.equal(await readFile(join(root, 'node_modules/dep/lib/index.js'), 'utf8'), drifted)
})

test('a patch that names a file outside its package is refused', async (t) => {
  for (const path of ['../escape.js', '/etc/passwd', 'lib/../../escape.js']) {
    assert.throws(
      () => parsePatch(PATCH.replaceAll('lib/index.js', path), 'dep@1.0.0.patch'),
      /outside its package/,
      path,
    )
  }
  const root = await fixture(t, {
    packages: { 'node_modules/dep': { name: 'dep', version: '1.0.0', files: {} } },
    patches: {},
  })
  await mkdir(join(root, 'node_modules/dep/lib'), { recursive: true })
  await writeFile(join(root, 'outside.js'), ORIGINAL)
  await symlink(join(root, 'outside.js'), join(root, 'node_modules/dep/lib/index.js'))
  await mkdir(join(root, 'patches'))
  await writeFile(join(root, 'patches/dep@1.0.0.patch'), PATCH)
  await assert.rejects(applyDependencyPatches({ root }), /not a regular file/)
  assert.equal(await readFile(join(root, 'outside.js'), 'utf8'), ORIGINAL)
})

test('a scoped package patch lives under its scope directory', async (t) => {
  assert.deepEqual(patchTarget('@scope/dep@3.4.1.patch'), { name: '@scope/dep', version: '3.4.1' })
  assert.throws(() => patchTarget('dep.patch'), /<name>@<version>\.patch/)
  const root = await fixture(t, {
    packages: {
      'node_modules/@scope/dep': { name: '@scope/dep', version: '3.4.1', files: { 'lib/index.js': ORIGINAL } },
    },
    patches: { '@scope/dep@3.4.1.patch': PATCH },
  })
  const [report] = await applyDependencyPatches({ root })
  assert.equal(report.copy, 'node_modules/@scope/dep')
  assert.equal(await readFile(join(root, 'node_modules/@scope/dep/lib/index.js'), 'utf8'), PATCHED)
})

test('installed copies are found by package name, so aliases count', () => {
  const lock = {
    packages: {
      '': { name: 'root' },
      'node_modules/dep': { version: '1.0.0' },
      'node_modules/dep-alias': { name: 'dep', version: '1.0.0' },
      'node_modules/dep-other': { name: 'other', version: '1.0.0' },
      'node_modules/linked': { name: 'dep', version: '1.0.0', link: true },
      'packages/dep': { name: 'dep', version: '1.0.0' },
    },
  }
  assert.deepEqual(installedCopies(lock, 'dep', '1.0.0'), ['node_modules/dep', 'node_modules/dep-alias'])
})

test('a malformed hunk is refused', () => {
  assert.throws(() => parsePatch(PATCH.replace('@@ -1,5 +1,5 @@', '@@ -1,6 +1,5 @@'), 'p'), /malformed hunk/)
  assert.throws(() => parsePatch('--- /dev/null\n+++ b/new.js\n@@ -0,0 +1 @@\n+x\n', 'p'), /only edits/)
})

test('every repository patch applies to the current install', async () => {
  const reports = await applyDependencyPatches({ root: new URL('..', import.meta.url).pathname })
  assert.ok(reports.length > 0)
  assert.deepEqual(
    reports.filter((report) => report.changed.length > 0).map((report) => report.copy),
    [],
    'the install should already be patched by postinstall',
  )
})
