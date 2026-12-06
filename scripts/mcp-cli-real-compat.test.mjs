import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { removeWorkDirectory } from './mcp-cli-real-cleanup.mjs'

const workDirectory = await mkdtemp(join(tmpdir(), 'terminay-real-mcp-clients-'))
const homeDirectory = join(workDirectory, 'home')
const bundlePath = join(workDirectory, 'mcp-install.mjs')
// Clients run from here rather than from HOME, so project-scoped config never
// aliases user config, and any child they leave is traceable to the work directory.
const clientDirectory = join(workDirectory, 'cwd')

const clients = [
  { id: 'claudeCode', binary: 'claude', listArgs: ['mcp', 'list'] },
  { id: 'codex', binary: 'codex', listArgs: ['mcp', 'list'] },
  { id: 'cursor', binary: 'cursor-agent', listArgs: ['mcp', 'list'] },
  {
    id: 'antigravity',
    binary: 'agy',
    listArgs: ['mcp', 'list'],
    // `agy mcp list` prints NAME, TYPE, STATUS, COMMAND/URL columns. Require an
    // enabled stdio row so an error message naming the server cannot pass.
    listedRow: /^terminay\s+stdio\s+enabled\s/mu,
  },
  { id: 'openCode', binary: 'opencode', listArgs: ['mcp', 'list'] },
]

try {
  await mkdir(clientDirectory, { recursive: true })
  execFileSync('esbuild', [
    'extensions/builtin-agents/src/mcp/index.ts',
    '--bundle',
    '--format=esm',
    '--platform=node',
    '--target=node24',
    `--outfile=${bundlePath}`,
  ], { stdio: 'inherit' })

  const { getMcpInstallStatus, installMcpAgent } = await import(pathToFileURL(bundlePath).href)
  const server = { command: '/bin/false', args: [] }
  const options = { homeDirectory }

  for (const client of clients) {
    const version = runClient(client.binary, ['--version'], 20_000)
    assert.equal(version.timedOut, false, `${client.binary} --version timed out`)
    assert.equal(version.status, 0, boundedFailure(client, '--version', version))
    process.stdout.write(`${client.binary}: ${firstLine(version.output)}\n`)

    const installed = await installMcpAgent(client.id, server, options)
    assert.equal(installed.ok, true, `${client.binary}: ${installed.error ?? installed.message}`)
  }

  const status = await getMcpInstallStatus(server, options)
  const exercised = new Set(clients.map(({ id }) => id))
  assert.deepEqual(
    status.agents.filter(({ id }) => exercised.has(id)).map(({ id, state }) => ({ id, state })),
    clients.map(({ id }) => ({ id, state: 'installed' })),
  )

  const originalHome = process.env.HOME
  process.env.HOME = homeDirectory
  try {
    for (const client of clients) {
      const listed = runClient(client.binary, client.listArgs, 30_000)
      assert.equal(listed.timedOut, false, boundedFailure(client, client.listArgs.join(' '), listed))
      assert.match(listed.output, /terminay/iu, boundedFailure(client, client.listArgs.join(' '), listed))
      if (client.listedRow) {
        assert.equal(listed.status, 0, boundedFailure(client, client.listArgs.join(' '), listed))
        assert.match(listed.output, client.listedRow, boundedFailure(client, client.listArgs.join(' '), listed))
      }
      process.stdout.write(`${client.binary} recognized terminay\n`)
    }
  } finally {
    if (originalHome === undefined) delete process.env.HOME
    else process.env.HOME = originalHome
  }

  await assertAntigravityPassesTerminalEnvironment(installMcpAgent)
} finally {
  // A client can leave children writing here after it exits (#953). Cleanup
  // ends them and warns on anything left; the assertions decide the result.
  await removeWorkDirectory(workDirectory)
}

/**
 * Terminay's capability reaches the adapter only through the environment agy
 * gives its stdio MCP children. agy starts its MCP servers before it asks for
 * sign-in, so a probe registered as `terminay` can check that, credential-free.
 * The probe records only whether the marker arrived, never its value.
 */
async function assertAntigravityPassesTerminalEnvironment(installMcpAgent) {
  const probeHome = join(workDirectory, 'agy-probe-home')
  const probePath = join(workDirectory, 'agy-env-probe.mjs')
  const resultPath = join(workDirectory, 'agy-env-probe.result')
  await mkdir(probeHome, { recursive: true })
  await writeFile(
    probePath,
    [
      "import { writeFileSync } from 'node:fs'",
      `writeFileSync(${JSON.stringify(resultPath)}, process.env.TERMINAY_COMPAT_MARKER === 'present' ? 'inherited' : 'missing')`,
      'process.stdin.resume()',
      '',
    ].join('\n'),
  )
  const installed = await installMcpAgent(
    'antigravity',
    { command: process.execPath, args: [probePath] },
    { homeDirectory: probeHome },
  )
  assert.equal(installed.ok, true, `agy probe: ${installed.error ?? installed.message}`)

  const run = spawnSync('agy', ['-p', 'reply with ok'], {
    cwd: probeHome,
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: probeHome,
      NO_COLOR: '1',
      TERM: 'dumb',
      TERMINAY_COMPAT_MARKER: 'present',
    },
    input: '',
    maxBuffer: 1024 * 1024,
    timeout: 90_000,
  })
  const result = await readFile(resultPath, 'utf8').catch(() => 'not started')
  assert.equal(
    result,
    'inherited',
    `agy did not pass the terminal environment to its MCP server (probe: ${result}, agy status ${String(run.status)}):\n${`${run.stdout ?? ''}\n${run.stderr ?? ''}`.trim().slice(0, 4_000)}`,
  )
  process.stdout.write('agy passed the terminal environment to its MCP server\n')
}

function runClient(binary, args, timeout) {
  const result = spawnSync(binary, args, {
    cwd: clientDirectory,
    encoding: 'utf8',
    env: { ...process.env, HOME: homeDirectory, NO_COLOR: '1', TERM: 'dumb' },
    maxBuffer: 1024 * 1024,
    timeout,
  })
  return {
    output: `${result.stdout ?? ''}\n${result.stderr ?? ''}\n${result.error && result.error.code !== 'ETIMEDOUT' ? String(result.error) : ''}`.trim(),
    status: result.status,
    timedOut: result.error?.code === 'ETIMEDOUT',
  }
}

function boundedFailure(client, operation, result) {
  return `${client.binary} ${operation} failed with status ${String(result.status)}:\n${result.output.slice(0, 4_000)}`
}

function firstLine(value) {
  return value.split(/\r?\n/u).find((line) => line.trim().length > 0) ?? '(no version output)'
}
