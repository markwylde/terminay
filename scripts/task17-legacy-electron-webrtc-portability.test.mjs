import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// The headless Node host E2E proof was removed with the canonical pairing
// rewrite (de349058b); scripts/webrtc-service-runtime.test.mjs now constructs
// the service from a bare userDataPath. This guard keeps the source portable.
test('the retired WebRTC compatibility service has no direct Electron runtime dependency', async () => {
  const source = await readFile(new URL('../electron/remote/service.ts', import.meta.url), 'utf8')

  assert.doesNotMatch(source, /from 'electron'/)
  assert.doesNotMatch(source, /require\(['"]electron['"]\)|import\(['"]electron['"]\)/)
  assert.match(source, /userDataPath\?: string/)
  assert.match(source, /options\.userDataPath \?\? options\.app\?\.getPath\('userData'\)/)
})
