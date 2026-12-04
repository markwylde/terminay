import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

// The file viewer reads and saves only through the server file session, which
// resolves every path against the project's canonical root. Desktop's main
// process offers no renderer channel that touches a file by path.
test('the Desktop main process registers no direct file channel', async () => {
  const root = new URL('../electron/', import.meta.url)
  const sources = (await readdir(root, { recursive: true })).filter(
    (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'),
  )
  assert.ok(sources.includes('main.ts'), 'scans the Desktop main process sources')
  for (const name of sources) {
    const source = await readFile(new URL(name, root), 'utf8')
    assert.doesNotMatch(source, /ipcMain\.(?:handle|on)\(\s*['"`]file:/u, `${name} registers a file:* IPC channel`)
  }
})
