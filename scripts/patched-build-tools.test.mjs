import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

// rimraf@2.6.3 and @electron/asar@3.4.1 run only while packaging (the Squirrel
// chain is Windows-only), and CI gives node-gyp local headers, so no
// pull-request lane exercises these patches. This runs the patched copies
// directly (ADR-0185).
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

const repository = fileURLToPath(new URL('..', import.meta.url))
const nodeGypCopies = [
  join(repository, 'node_modules/node-gyp'),
  join(repository, 'node_modules/@npmcli/run-script/node_modules/node-gyp'),
]

/** Serve a Node headers tarball and its SHASUMS256.txt, as nodejs.org does. */
async function headersServer(t, { corruptChecksum }) {
  const root = await mkdtemp(join(tmpdir(), 'patched-node-gyp-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const version = '24.15.0'
  const name = `node-v${version}`
  await mkdir(join(root, name, 'include/node'), { recursive: true })
  await writeFile(join(root, name, 'include/node/node_version.h'), '#define NODE_MAJOR_VERSION 24\n')
  await writeFile(join(root, name, 'include/node/common.gypi'), '{}\n')
  // More than one read's worth, so the checksum depends on every chunk.
  await writeFile(join(root, name, 'include/node/large.h'), randomBytes(1024 * 1024).toString('hex'))
  const tarball = join(root, `${name}-headers.tar.gz`)
  await require('tar').create({ gzip: true, file: tarball, cwd: root }, [name])
  const bytes = await readFile(tarball)
  const digest = corruptChecksum ? '0'.repeat(64) : createHash('sha256').update(bytes).digest('hex')
  const files = new Map([
    [`/v${version}/${name}-headers.tar.gz`, bytes],
    [`/v${version}/SHASUMS256.txt`, Buffer.from(`${digest}  ${name}-headers.tar.gz\n`)],
  ])
  const server = createServer((request, response) => {
    const body = files.get(new URL(request.url, 'http://x').pathname)
    response.writeHead(body ? 200 : 404).end(body)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return { root, version, url: `http://127.0.0.1:${server.address().port}` }
}

async function nodeGypInstall(copy, { version, url, devdir }) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^npm_config_/iu.test(key)))
  try {
    await promisify(execFile)(process.execPath, [join(copy, 'bin/node-gyp.js'), 'install', `--target=${version}`, `--dist-url=${url}`, `--devdir=${devdir}`], { env, timeout: 60_000 })
    return { ok: true }
  } catch (error) {
    return { ok: false, output: `${error.stdout}${error.stderr}` }
  }
}

for (const copy of nodeGypCopies) {
  const version = require(join(copy, 'package.json')).version
  test(`patched node-gyp ${version} downloads, verifies and extracts Node headers`, async (t) => {
    const server = await headersServer(t, { corruptChecksum: false })
    const devdir = join(server.root, 'devdir')
    const result = await nodeGypInstall(copy, { ...server, devdir })
    assert.equal(result.ok, true, result.output)
    assert.ok(existsSync(join(devdir, server.version, 'include/node/large.h')))
    assert.ok(existsSync(join(devdir, server.version, 'installVersion')))
  })

  test(`patched node-gyp ${version} rejects headers whose checksum does not match`, async (t) => {
    const server = await headersServer(t, { corruptChecksum: true })
    const devdir = join(server.root, 'devdir')
    const result = await nodeGypInstall(copy, { ...server, devdir })
    assert.equal(result.ok, false)
    assert.match(result.output, /checksum|shasum/iu)
    assert.equal(existsSync(join(devdir, server.version, 'installVersion')), false)
  })
}
