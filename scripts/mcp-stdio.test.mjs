import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { build } from 'esbuild'

const EXPECTED_TOOLS = [
  'arrange_tabs',
  'cancel_macro',
  'close_project',
  'close_tab',
  'close_terminal',
  'close_window',
  'close_workspace_window',
  'create_automation',
  'create_folder',
  'create_project',
  'create_workflow',
  'create_workflow_template',
  'delete_automation',
  'delete_folder',
  'delete_shell_profile',
  'delete_workflow',
  'delete_workflow_template',
  'desktop_act',
  'desktop_screenshot',
  'desktop_windows',
  'dismiss_missed_runs',
  'dismiss_notification',
  'focus_home',
  'focus_project',
  'focus_tab',
  'focus_terminal',
  'get_automation',
  'get_connection_metrics',
  'get_layout',
  'get_mcp_capabilities',
  'get_settings',
  'get_terminal_status',
  'get_workflow',
  'get_workflow_template',
  'list_automation_runs',
  'list_automations',
  'list_macros',
  'list_notifications',
  'list_projects',
  'list_recent_folders',
  'list_shell_profiles',
  'list_terminals',
  'list_windows',
  'list_workflow_templates',
  'list_workflows',
  'list_workspace_windows',
  'move_project',
  'move_tab',
  'move_tab_to_folder',
  'move_terminal_to_project',
  'open_desktop',
  'open_file',
  'open_terminal',
  'open_workspace_window',
  'prune_automation_runs',
  'read_terminal',
  'remove_automation_run',
  'rename_folder',
  'rename_terminal',
  'rename_workspace_window',
  'reorder_folders',
  'reorder_shell_profiles',
  'resize_pane',
  'run_automation',
  'run_command',
  'run_macro',
  'save_shell_profile',
  'search_terminal',
  'select_folder',
  'send_notification',
  'set_automation_enabled',
  'set_default_shell_profile',
  'set_workflow_title',
  'show_window',
  'split_terminal',
  'stop_automation_run',
  'update_automation',
  'update_project',
  'update_settings',
  'update_terminal',
  'update_workflow',
  'update_workflow_step',
  'update_workflow_template',
  'wait_for_attention',
  'wait_for_command',
  'wait_for_idle',
  'write_terminal',
]

test('MCP stdio adapter registers every tool and round-trips operations through control scope', async () => {
  const testDir = await mkdtemp(join(tmpdir(), 'terminay-mcp-stdio-'))
  const socketPath = join(testDir, 'control.sock')
  const entryPath = join(testDir, 'mcp-entry.mjs')
  const seen = []

  await build({
    bundle: true,
    entryPoints: [new URL('../apps/terminay-server/src/desktopMcpEntry.ts', import.meta.url).pathname],
    format: 'esm',
    outfile: entryPath,
    platform: 'node',
    target: 'node20',
  })

  const { ControlCapabilityStore, createControlEndpoint } = await importBundled('../apps/terminay-server/src/mcp/controlEndpoint.ts')
  const capabilities = new ControlCapabilityStore({ tokenFactory: () => 'project-a-token' })
  capabilities.mint('project-a-caller', 'project-a')
  const controlServer = createControlEndpoint({
    socketPath,
    capabilities,
    dispatch: async (request, scope) => {
      const { op } = request
      // The adapter's own lookup of connected servers' tools is not a tool call.
      if (op === 'list_connected_tools') return { ok: true, result: { tools: [] } }
      seen.push({ scope, op, params: request.params })
      if (op === 'list_terminals') {
        return {
          ok: true,
          result: {
            terminals: [
              {
                terminal: 'project-a-caller',
                name: 'Agent',
                busy: false,
                attention: false,
                cwd: '/workspace/a',
                lastActivityAgoMs: 10,
                exitCode: null,
                self: true,
              },
              {
                terminal: 'project-a-worker',
                name: 'Worker',
                busy: true,
                attention: false,
                cwd: '/workspace/a',
                lastActivityAgoMs: 2,
                exitCode: null,
                self: false,
              },
            ],
          },
        }
      }
      if (op === 'write_terminal') {
        return { ok: true, result: { ok: true } }
      }
      return {
        ok: false,
        error: {
          code: 'terminal_not_found',
          message: 'The requested terminal is outside the calling project.',
        },
      }
    },
  })

  await controlServer.start()
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entryPath],
    env: {
      ...process.env,
      TERMINAY_CONTROL_SOCKET: socketPath,
      TERMINAY_CONTROL_TOKEN: 'project-a-token',
    },
    stderr: 'pipe',
  })
  const client = new Client({ name: 'terminay-test-client', version: '1.0.0' })

  try {
    await client.connect(transport)

    const tools = await client.listTools()
    assert.deepEqual(
      tools.tools.map((tool) => tool.name).sort(),
      EXPECTED_TOOLS,
    )

    const listed = await client.callTool({
      name: 'list_terminals',
      arguments: {},
    })
    assert.notEqual(listed.isError, true)
    assert.match(textFromToolResult(listed), /"terminal":"project-a-worker"/)
    assert.match(textFromToolResult(listed), /"self":true/)

    const wrote = await client.callTool({
      name: 'write_terminal',
      arguments: {
        terminal: 'project-a-worker',
        text: 'printf ok',
        submit: true,
      },
    })
    assert.notEqual(wrote.isError, true)
    assert.match(textFromToolResult(wrote), /write_terminal ok/)

    const rejected = await client.callTool({
      name: 'read_terminal',
      arguments: { terminal: 'project-b-secret' },
    })
    assert.equal(rejected.isError, true)
    assert.match(textFromToolResult(rejected), /outside the calling project/)

    // Identity comes from the capability, never from a parameter.
    assert.deepEqual(
      seen.map(({ scope, op, params }) => ({
        terminalSessionId: scope.terminalSessionId,
        projectId: scope.projectId,
        scope: scope.scope,
        op,
        params,
      })),
      [
        { terminalSessionId: 'project-a-caller', projectId: 'project-a', scope: 'write', op: 'list_terminals', params: {} },
        {
          terminalSessionId: 'project-a-caller',
          projectId: 'project-a',
          scope: 'write',
          op: 'write_terminal',
          params: { terminal: 'project-a-worker', text: 'printf ok', submit: true },
        },
        {
          terminalSessionId: 'project-a-caller',
          projectId: 'project-a',
          scope: 'write',
          op: 'read_terminal',
          params: { terminal: 'project-b-secret', format: 'text', max_bytes: 16384 },
        },
      ],
    )
    for (const { scope } of seen) {
      assert.match(scope.connectionId, /^connection-\d+$/)
      assert.ok(scope.signal instanceof AbortSignal)
      assert.equal(typeof scope.requestId, 'string')
    }
  } finally {
    await client.close().catch(() => {})
    await controlServer.stop()
    await rm(testDir, { recursive: true, force: true })
  }
})

// @covers mcp-server: Stdio adapter lifecycle
test('MCP stdio adapter rejects operation without an inherited terminal capability', async () => {
  const testDir = await mkdtemp(join(tmpdir(), 'terminay-mcp-stdio-no-token-'))
  const entryPath = join(testDir, 'mcp-entry.mjs')
  await build({
    bundle: true,
    entryPoints: [new URL('../apps/terminay-server/src/desktopMcpEntry.ts', import.meta.url).pathname],
    format: 'esm',
    outfile: entryPath,
    platform: 'node',
    target: 'node20',
  })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entryPath],
    env: { ...process.env, TERMINAY_CONTROL_TOKEN: '' },
    stderr: 'pipe',
  })
  const client = new Client({ name: 'terminay-no-token-test', version: '1.0.0' })
  try {
	await assert.rejects(client.connect(transport), /Connection closed/)
  } finally {
    await client.close().catch(() => {})
    await rm(testDir, { recursive: true, force: true })
  }
})

function textFromToolResult(result) {
  return result.content
    .filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n')
}

async function importBundled(relativePath) {
  const tempDir = await mkdtemp(join(tmpdir(), 'terminay-mcp-stdio-bundle-'))
  const outputPath = join(tempDir, `${relativePath.split('/').pop()}.mjs`)
  await build({
    bundle: true,
    entryPoints: [new URL(relativePath, import.meta.url).pathname],
    format: 'esm',
    outfile: outputPath,
    platform: 'node',
    target: 'node20',
  })
  return import(outputPath)
}
