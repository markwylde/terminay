import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import test from 'node:test'
import { checkHostedApp, HOSTED_CONFIG } from './verify-hosted-app.mjs'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
const sha256 = (text) => createHash('sha256').update(text).digest('hex')
const site = { 'index.html': '<p>app</p>', 'manager.js': 'manage()', 'sw.js': 'work()' }

function check(changes = {}, signer = privateKey) {
  const files = Object.fromEntries(Object.entries(site).map(([name, text]) => [name, sha256(text)]))
  // Not reachable on the manager origin, so it must not be fetched there.
  files['app-view.html'] = sha256('frame')
  const payload = JSON.stringify({ createdAt: 'today', files, sha: 'a'.repeat(40), version: 1 })
  const served = {
    '/': site['index.html'],
    '/app-manifest.json': JSON.stringify({ payload, signature: sign(null, Buffer.from(payload), signer).toString('base64') }),
    '/hosted-config.js': `${HOSTED_CONFIG}\n`,
    ...Object.fromEntries(Object.entries(site).map(([name, text]) => [`/${name}`, text])),
    ...changes,
  }
  return checkHostedApp({
    fetchImpl: async (url) => served[url.pathname] === undefined
      ? new Response('', { status: 404 })
      : new Response(served[url.pathname]),
    publicKey: key,
  })
}

test('an unchanged hosted app passes', async () => {
  const result = await check()
  assert.deepEqual(result.problems, [])
  assert.equal(result.files, 3)
})

test('a changed file, page, setting or signer is reported', async () => {
  assert.deepEqual((await check({ '/manager.js': 'manage();steal()' })).problems, ['/manager.js differs from the signed build'])
  assert.deepEqual((await check({ '/': '<p>app</p><script src="//evil.example"></script>' })).problems, ['/ differs from the signed build'])
  assert.deepEqual((await check({ '/sw.js': undefined })).problems, ['/sw.js could not be checked: answered 404'])
  assert.deepEqual((await check({ '/hosted-config.js': 'steal()' })).problems, ['/hosted-config.js differs from the production settings'])
  assert.deepEqual((await check({ '/app-manifest.json': undefined })).problems, ['the signed file list could not be read: answered 404'])
  assert.deepEqual((await check({}, generateKeyPairSync('ed25519').privateKey)).problems, ['the file list is not signed by our CI'])
})
