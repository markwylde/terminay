## Why

Every opencode agent running in a Terminay terminal acts as the same terminal through Terminay MCP (#943). One agent's `get_workflow` returns another terminal's workflow, its `update_workflow_step` notes land on that workflow, and it types into and closes terminals with that terminal's identity and approvals. Terminay identifies an MCP caller only by the `TERMINAY_CONTROL_TOKEN` its process inherits from its terminal. opencode 2.4 runs MCP servers inside its shared `opencode serve --service` background service, not as children of each TUI, so every opencode MCP server carries the token of whichever terminal started the service first. A `TERMINAY_CONTROL_TOKEN` was also found written into `~/.config/opencode/opencode.json` under the `terminay` entry's `environment`, which bakes one terminal's capability into the user's global configuration.

## What Changes

- In Terminay terminals, `opencode` runs with `--standalone`, opencode's switch for a private server instead of the background service. Each TUI then starts its own MCP servers, which inherit its own terminal's token. This is a terminal command default contributed by the built-in agents extension, the same mechanism that runs `codex` with `--no-daemon`. It applies only when the installed opencode lists `--standalone` in its `--help`, and that check runs opencode with a throwaway home so it writes nothing of the user's.
- opencode 2.4.2 refuses `--standalone` in front of most subcommands (`upgrade`, `serve`, `mcp`, `service`, …) and together with `--server`. A command default may therefore name first arguments before which its flags are left out. The opencode default names the subcommands opencode 2.4.2 refuses it before, the other subcommands its `--help` lists except `run` and `mini`, which start an agent, and `--server`. The field is a contract addition, so the extension API moves to 3.10.
- The OpenCode MCP install target never writes a `TERMINAY_CONTROL_TOKEN` or `TERMINAY_CONTROL_SOCKET` value into opencode's configuration. Registration status reports a `terminay` entry that carries one as changed, in both the stable `mcp.terminay` and the `mcp.servers.terminay` layouts, and install, repair or removal removes it.
- A new ADR approves `opencode` → `--standalone` and the first-argument exceptions, superseding ADR-0124.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `extension-platform`: a command default's resolution may name first arguments before which its flags are left out.
- `shell-profiles-and-terminal-launch`: integrated shells honour those exceptions.
- `builtin-agents-extension`: adds the OpenCode `--standalone` terminal command default.
- `mcp-server`: the OpenCode registration never holds a terminal's control token or socket, and install, repair and removal remove them.

## Impact

- `packages/extension-api`: resolution type, validation and limits.
- `packages/server-core`: command default registry, its environment encoding, and the bash, zsh, fish and PowerShell integration scripts.
- `extensions/builtin-agents`: `src/commandDefaults.ts`, `src/index.ts`, `src/chat/locate.ts` (locating `opencode`), `package.json`, `src/mcp/openCode.ts`, and their tests.
- `e2e/shell-integration.spec.ts` and a fake `opencode` fixture: two opencode terminals each read their own workflow.
- `openspec/adr/`: ADR-0183 and the index.
- Users: inside Terminay terminals, the opencode TUI, `run` and `mini` no longer attach to or start the shared background service, so sessions they host are not shared with opencode clients outside that terminal. Other subcommands, and opencode outside Terminay, are unchanged.
