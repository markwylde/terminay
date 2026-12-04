import assert from 'node:assert/strict'
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const bundleDirectory = await mkdtemp(path.join(os.tmpdir(), 'terminay-symlink-save-bundle-'))
const outputPath = path.join(bundleDirectory, 'file-buffer-service.cjs')

await build({
  bundle: true,
  entryPoints: ['electron/fileViewer/fileBufferService.ts'],
  format: 'cjs',
  logLevel: 'silent',
  outfile: outputPath,
  platform: 'node',
})

const { FileBufferService } = require(outputPath)

test.after(async () => {
  await rm(bundleDirectory, { force: true, recursive: true })
})

// A stow-style layout: home/.zshrc is a relative symlink into a dotfiles repo
// in a different directory.
async function createStowLayout() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'terminay-symlink-save-'))
  const home = path.join(root, 'home')
  const dotfiles = path.join(root, 'dotfiles', 'zsh')
  await mkdir(home, { recursive: true })
  await mkdir(dotfiles, { recursive: true })
  const targetPath = path.join(dotfiles, '.zshrc')
  const linkPath = path.join(home, '.zshrc')
  await writeFile(targetPath, 'export OLD=1\n', 'utf8')
  await symlink(path.relative(home, targetPath), linkPath)
  return { dotfiles, home, linkPath, root, service: new FileBufferService(() => home), targetPath }
}

test('saving a file opened through a symlink keeps the link and writes the target', async () => {
  const { home, linkPath, root, service, targetPath } = await createStowLayout()
  const linkTextBefore = await readlink(linkPath)

  try {
    const result = await service.saveFile({ data: 'export NEW=1\n', kind: 'text', path: linkPath })

    const linkStats = await lstat(linkPath)
    assert.equal(linkStats.isSymbolicLink(), true, 'the symlink was replaced by a regular file')
    assert.equal(await readlink(linkPath), linkTextBefore)
    assert.equal(await readFile(targetPath, 'utf8'), 'export NEW=1\n')
    assert.equal(await readFile(linkPath, 'utf8'), 'export NEW=1\n')
    assert.equal(result.path, linkPath)
    assert.deepEqual(await readdir(home), ['.zshrc'], 'no temporary file is left beside the link')
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('saving through a chain of symlinks writes the final target and keeps every link', async () => {
  const { home, linkPath, root, service, targetPath } = await createStowLayout()
  const outerLinkPath = path.join(home, 'zshrc-alias')
  await symlink('.zshrc', outerLinkPath)

  try {
    await service.saveFile({ dataBase64: Buffer.from('chained\n').toString('base64'), kind: 'binary', path: outerLinkPath })

    assert.equal((await lstat(outerLinkPath)).isSymbolicLink(), true)
    assert.equal((await lstat(linkPath)).isSymbolicLink(), true)
    assert.equal(await readFile(targetPath, 'utf8'), 'chained\n')
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('saving through a symlink keeps the target file mode', async () => {
  const { linkPath, root, service, targetPath } = await createStowLayout()
  await chmod(targetPath, 0o600)

  try {
    await service.saveFile({ data: 'private\n', kind: 'text', path: linkPath })

    assert.equal((await stat(targetPath)).mode & 0o777, 0o600)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('saving through a dangling symlink fails and leaves the link in place', async () => {
  const { home, root, service } = await createStowLayout()
  const danglingPath = path.join(home, 'dangling')
  await symlink('missing-target', danglingPath)

  try {
    await assert.rejects(service.saveFile({ data: 'lost\n', kind: 'text', path: danglingPath }))

    assert.equal((await lstat(danglingPath)).isSymbolicLink(), true)
    assert.equal(await readlink(danglingPath), 'missing-target')
    assert.deepEqual((await readdir(home)).sort(), ['.zshrc', 'dangling'])
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('saving a regular file and a new file still works', async () => {
  const { home, root, service } = await createStowLayout()
  const plainPath = path.join(home, 'plain.txt')
  const newPath = path.join(home, 'new.txt')
  await writeFile(plainPath, 'before\n', 'utf8')

  try {
    await service.saveFile({ data: 'after\n', kind: 'text', path: plainPath })
    await service.saveFile({ data: 'created\n', kind: 'text', path: newPath })

    assert.equal(await readFile(plainPath, 'utf8'), 'after\n')
    assert.equal(await readFile(newPath, 'utf8'), 'created\n')
    assert.equal((await lstat(plainPath)).isFile(), true)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})
