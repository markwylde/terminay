## Why

An MCP server installed inside a bot's container, for example with `claude mcp add` from the bot's Shell tab or desktop, works when the user runs `claude` there by hand, but the bot's own sessions never see it. Settings in the bot's `~/.claude/settings.json` (permission rules, hooks, plugins, model) are ignored in the same way.

The cause is the launch. Claude Code bot executions run with `--setting-sources ""` and `--strict-mcp-config`, and with `--bare` when the bot signs in with an API key. Those flags were copied from the host-side agent chat (ADR-0067), which runs the user's own CLI on their own machine and so must stay confined. A bot runs in its own isolated container, and each bot keeps its own MCP servers and settings (ADR-0090), so the lockdown only gets in the way. ADR-0151 already had to route memory round it.

## What Changes

- A Claude Code work execution loads the bot's own Claude Code configuration from its home: user-scope MCP servers (`~/.claude.json`), project and local MCP servers, and the user, project and local settings files. Terminay's servers are still given with `--mcp-config`, and win when a name clashes.
- A Claude Code work execution also loads `CLAUDE.md` from the bot's home, which no bot session loaded before.
- A Claude Code work execution with an API key no longer runs with `--bare`, which skips user MCP servers, hooks, plugins, `CLAUDE.md` and auto-memory even without the other flags. Every sign-in way now launches the same way, and the selected key still wins over a saved device login.
- Terminay passes its own settings with `--settings`, which take precedence over the bot's settings files. They fix the agent's declared launch environment (the tool-shell prefix that strips credentials and runtime tokens from tool commands, hooks and configured MCP servers), the credential variable list, and native memory (on, at the declared location). Without them the bot's `settings.json` could turn each of those off.
- In Ask me mode, permission rules and hooks in the bot's home decide the tool calls they cover. Everything else still asks.
- A Codex work execution keeps reading `~/.codex/config.toml` in the bot's home, as it already does; Terminay's servers stay `-c` overrides on top of it.
- A remember execution keeps the full lockdown: no MCP servers of any origin, no settings sources, every tool off, and `--bare` with an API key, unchanged.
- An API-key launch now loads native memory, so its context block no longer carries the memory index.
- The host-side agent chat (Pixel) keeps its own strict launch; it does not share this code path.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-cli-runtime`: new requirements that work executions load the bot's own configuration beside Terminay's servers (Claude Code and Codex), that Terminay's launch settings take precedence over it, and that the approval mode stays Terminay's; the remember requirement says it loads none of that configuration.
- `bot-environment`: Native memory location no longer treats an API-key Claude Code launch as one with native memory off.

## Impact

- `packages/server-core/src/botService/native.ts` (`nativeArguments`, `launchLoadsNativeMemory`) and its tests.
- `packages/server-core/src/botService/agentProcess.ts`, which passes the pinned launch environment and native memory location.
- `extensions/builtin-agents/test/bots/native-gate.mjs` and `claude-login.mjs`, the in-image gates that mirror the launch, run for each pinned CLI version.
- New ADR-0172, superseding ADR-0151 in part.
- No protocol, UI or stored-data change.
