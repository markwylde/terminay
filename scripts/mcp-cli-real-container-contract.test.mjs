import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const text = (path) => readFile(new URL(path, root), 'utf8')

// @covers mcp-server: Isolated provider compatibility coverage
test('real MCP client compatibility installs latest CLIs inside an isolated image', async () => {
  const [dockerfile, runner, probe, packageJson] = await Promise.all([
    text('Dockerfile.mcp-cli-compat'),
    text('scripts/run-mcp-cli-real-tests.sh'),
    text('scripts/mcp-cli-real-compat.test.mjs'),
    text('package.json'),
  ])
  const scripts = JSON.parse(packageJson).scripts
  // The image bundles the same parser release that ships.
  const locked = JSON.parse(await text('package-lock.json')).packages['node_modules/smol-toml'].version
  assert.match(dockerfile, new RegExp(`smol-toml@${escapeRegex(locked)}$`, 'mu'))

  assert.equal(scripts['e2e:mcp-cli-real-tests'], 'sh scripts/run-mcp-cli-real-tests.sh')
  for (const packageName of [
    '@anthropic-ai/claude-code',
    '@openai/codex',
    'opencode-ai',
  ]) {
    assert.match(dockerfile, new RegExp(`${escapeRegex(packageName)}@latest`, 'u'))
  }
  assert.match(
    dockerfile,
    /--allow-scripts=@anthropic-ai\/claude-code,esbuild,opencode-ai,@github\/keytar,node-pty/u,
  )
  assert.match(dockerfile, /curl https:\/\/cursor\.com\/install -fsS \| bash/u)
  assert.match(dockerfile, /curl -fsSL https:\/\/antigravity\.google\/cli\/install\.sh \| bash/u)
  assert.doesNotMatch(dockerfile, /gemini-cli/u)
  assert.match(runner, /--build-arg "CLI_COMPAT_CACHE_BUST=\$cache_bust"/u)
  assert.match(runner, /arm64\|aarch64\) platform=linux\/arm64/u)
  assert.match(runner, /x86_64\|amd64\) platform=linux\/amd64/u)
  assert.match(runner, /docker run[\s\S]*--rm[\s\S]*--network none/u)
  assert.doesNotMatch(runner, /^\s+(?:--volume|-v(?:[ =]|$))/mu)
  assert.doesNotMatch(runner, /HOME|\.claude|\.codex|\.cursor|\.gemini|opencode/u)

  for (const command of [
    "binary: 'claude', listArgs: ['mcp', 'list']",
    "binary: 'codex', listArgs: ['mcp', 'list']",
    "binary: 'cursor-agent', listArgs: ['mcp', 'list']",
    "binary: 'agy',",
    "binary: 'opencode', listArgs: ['mcp', 'list']",
  ]) {
    assert.match(probe, new RegExp(escapeRegex(command), 'u'))
  }
  assert.match(probe, /mkdtemp\(join\(tmpdir\(\), 'terminay-real-mcp-clients-'\)\)/u)
  assert.match(probe, /process\.env\.HOME = homeDirectory/u)
  assert.match(
    dockerfile,
    /^COPY --chown=node:node scripts\/mcp-cli-real-cleanup\.mjs scripts\/mcp-cli-real-cleanup\.mjs$/mu,
  )
  assert.match(probe, /import \{ removeWorkDirectory \} from '\.\/mcp-cli-real-cleanup\.mjs'/u)
  // The top-level finally (at column 0) ends with the cleanup call, so it runs
  // whether or not an assertion failed.
  assert.match(probe, /^\} finally \{\n(?: .*\n|\n)*? {2}await removeWorkDirectory\(workDirectory\)\n\}$/mu)
  assert.doesNotMatch(probe, /await rm\(workDirectory/u)
})

test('Gitea CI calls the Docker compatibility entrypoint', async () => {
  const workflow = await text('.gitea/workflows/ci.yml')
  assert.match(workflow, /^ {2}mcp-cli-compatibility:$/mu)
  assert.match(workflow, /name: Real MCP CLI compatibility/u)
  assert.match(workflow, /run: npm run e2e:mcp-cli-real-tests/u)
})

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}
