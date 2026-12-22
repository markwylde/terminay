// Compares the app that app.terminay.com serves with the file list our CI
// signed when it built it. Whoever can change those files can use every
// device credential saved in a browser, so this runs away from the hosting.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const APP_ORIGIN = 'https://app.terminay.com'
// The private half is a CI secret of the repository that builds the app.
export const MANIFEST_PUBLIC_KEY = 'MCowBQYDK2VwAyEAiI4uE7oWsqc4xo/UmoY/LrM53PtZHnagEKPGxf9ligY='
// The one script the server writes itself, so the signed list cannot hold it.
export const HOSTED_CONFIG = 'globalThis.__TERMINAY_HOSTED__ = Object.freeze({"appServer":"https://app.terminay.com","sessionServer":"https://<session>.terminay.com"})'
// Served only on session origins, so the manager origin answers 404.
const SESSION_ONLY = new Set(['app-view.html'])

export async function checkHostedApp({ fetchImpl = fetch, origin = APP_ORIGIN, publicKey = MANIFEST_PUBLIC_KEY } = {}) {
  const get = async (path) => {
    const response = await fetchImpl(new URL(path, origin), {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) throw new Error(`answered ${response.status}`)
    return Buffer.from(await response.arrayBuffer())
  }

  let payload
  let signature
  try {
    ({ payload, signature } = JSON.parse((await get('/app-manifest.json')).toString('utf8')))
  } catch (error) {
    return { problems: [`the signed file list could not be read: ${error.message}`] }
  }
  const key = createPublicKey({ format: 'der', key: Buffer.from(publicKey, 'base64'), type: 'spki' })
  if (!verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64'))) {
    return { problems: ['the file list is not signed by our CI'] }
  }
  const manifest = JSON.parse(payload)
  const problems = []
  const paths = Object.keys(manifest.files).filter((name) => !SESSION_ONLY.has(name))
  for (const required of ['index.html', 'manager.js', 'sw.js']) {
    if (!paths.includes(required)) problems.push(`the file list has no ${required}`)
  }
  const checks = paths.map((name) => ({ expected: manifest.files[name], path: `/${name}` }))
  // What a browser opens. The server maps this path to index.html.
  checks.push({ expected: manifest.files['index.html'], path: '/' })
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let check = checks.shift(); check; check = checks.shift()) {
      try {
        const actual = createHash('sha256').update(await get(check.path)).digest('hex')
        if (actual !== check.expected) problems.push(`${check.path} differs from the signed build`)
      } catch (error) {
        problems.push(`${check.path} could not be checked: ${error.message}`)
      }
    }
  }))
  try {
    if ((await get('/hosted-config.js')).toString('utf8').trim() !== HOSTED_CONFIG) {
      problems.push('/hosted-config.js differs from the production settings')
    }
  } catch (error) {
    problems.push(`/hosted-config.js could not be checked: ${error.message}`)
  }
  return { createdAt: manifest.createdAt, files: paths.length, problems, sha: manifest.sha }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { createdAt, files, problems, sha } = await checkHostedApp()
  for (const problem of problems) console.error(`::error::${APP_ORIGIN}: ${problem}`)
  if (problems.length > 0) process.exit(1)
  console.log(`${APP_ORIGIN} serves build ${sha} of ${createdAt} unchanged (${files} files).`)
}
