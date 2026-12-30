import { execFile } from 'node:child_process'
import { appendFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { getNextVersion } from './release-utils.mjs'

const execFileAsync = promisify(execFile)
const stableTag = /^v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/u

async function git(...args) {
  const { stdout } = await execFileAsync('git', args, { maxBuffer: 10 * 1024 * 1024 })
  return stdout.trim()
}

function githubApi(repository, token) {
  return async (path, body) => {
    const method = body === undefined ? 'GET' : 'POST'
    const response = await fetch(`https://api.github.com/repos/${repository}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'terminay-release-script',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) {
      throw new Error(`GitHub ${method} ${path} failed (${response.status}): ${await response.text()}`)
    }
    return response.json()
  }
}

async function findRelease(api, tag) {
  // The public lookup by tag can miss drafts. Enumerate the authenticated
  // listing through the last page so duplicate drafts fail closed.
  let match
  for (let page = 1; ; page += 1) {
    const releases = await api(`/releases?per_page=100&page=${page}`)
    for (const release of releases) {
      if (release.tag_name !== tag) continue
      if (match) throw new Error(`Multiple GitHub releases use ${tag}`)
      match = release
    }
    if (releases.length < 100) return match
  }
}

async function verifyReservedTag(tag, expectedCommit) {
  const ref = `refs/tags/${tag}`
  const refs = await git('ls-remote', '--exit-code', '--tags', 'origin', ref, `${ref}^{}`)
  const revisions = new Map(refs.split('\n').map((line) => {
    const [revision, name] = line.split('\t')
    return [name, revision]
  }))
  const commit = revisions.get(`${ref}^{}`) ?? revisions.get(ref)
  if (commit !== expectedCommit) {
    throw new Error(`GitHub tag ${tag} does not resolve to the release source`)
  }
}

async function prepareRelease() {
  const targetCommitish = await git('rev-parse', 'HEAD')
  const latestTag = (await git('tag', '--list', 'v*', '--sort=-version:refname'))
    .split('\n').find((tag) => stableTag.test(tag))
  const sourceTags = (await git('tag', '--points-at', targetCommitish, '--list', 'v*'))
    .split('\n').filter((tag) => stableTag.test(tag))

  const token = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim()
  const repository = process.env.GITHUB_REPOSITORY?.trim()
  const api = token && repository ? githubApi(repository, token) : null
  if (!api && (process.env.GITHUB_ACTIONS === 'true' || process.env.GITHUB_OUTPUT)) {
    throw new Error('GitHub Actions release preparation requires a token and GITHUB_REPOSITORY')
  }

  // Only an unfinished release for the highest stable tag may be retried.
  // An older tagged commit cannot start a new release or become latest again.
  if (sourceTags.length && (!api || !sourceTags.includes(latestTag))) return null

  let tag = latestTag
  const reserved = sourceTags.includes(tag)
  if (!reserved) {
    const range = latestTag ? `${latestTag}..${targetCommitish}` : targetCommitish
    const messages = (await git('log', range, '--format=%B%x1e')).split('\x1e').map((message) => message.trim()).filter(Boolean)
    const version = getNextVersion({ latestTag, messages })
    if (!version) return null
    tag = `v${version}`
  }

  if (!api) {
    await git('tag', tag)
    await git('push', 'origin', tag)
    return tag
  }

  const existing = await findRelease(api, tag)
  if (existing && (existing.prerelease || !reserved)) {
    throw new Error(`Conflicting GitHub release for ${tag}`)
  }
  if (existing && !existing.draft) return null
  if (reserved) await verifyReservedTag(tag, targetCommitish)
  if (existing) return tag

  if (!reserved) {
    // GitHub need not create a draft's tag until publication. The build jobs
    // already need the remote tag, so reserve its ref explicitly.
    const ref = `refs/tags/${tag}`
    const created = await api('/git/refs', { ref, sha: targetCommitish })
    if (created.ref !== ref || created.object?.sha !== targetCommitish) {
      throw new Error(`GitHub did not reserve ${tag} at the release source`)
    }
  }

  await api('/releases', {
    tag_name: tag,
    target_commitish: targetCommitish,
    name: tag,
    body: 'Release in progress.',
    draft: true,
    prerelease: false,
    generate_release_notes: false,
  })
  if (!reserved) await git('tag', tag, targetCommitish)
  return tag
}

const tag = await prepareRelease()
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, tag ? `tag=${tag}\nno_release=false\n` : 'no_release=true\n')
}
console.log(tag ? `Prepared release ${tag}` : 'No release needed')
