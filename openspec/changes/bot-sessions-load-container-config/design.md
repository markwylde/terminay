## Context

`nativeArguments` in `packages/server-core/src/botService/native.ts` builds every bot launch. For `claude-code-cli` it passes `--setting-sources ""`, `--strict-mcp-config` and `--mcp-config {Terminay's servers}`, and `--bare` when the credential environment holds `ANTHROPIC_API_KEY` (`nativeApiKeyLaunch`). Commit c8dff627 copied these flags from the agent-chat launcher in `extensions/builtin-agents/src/chat/claudeCode.ts`. That launcher runs the user's own CLI on the host under ADR-0067, and stays as it is: it is a separate code path, and this change does not touch it.

The boundary that matters for a bot is its container (ADR-0089). Its home is a per-bot volume, and its configuration there belongs to that bot (ADR-0090). Loading that configuration does not reach the host, other bots or Terminay's own state. Inside the container, two Terminay guarantees do rest on the launch environment, and a settings file can override environment variables:

- `CLAUDE_CODE_SHELL_PREFIX=/usr/local/bin/terminay-tool-shell` (declared in the agent contribution's `launchEnvironment`) wraps tool commands, hooks and MCP stdio launches. It unsets the variables named in `TERMINAY_CREDENTIAL_VARIABLES` and Terminay's runtime and MCP tokens, and lets only Terminay's fixed adapters keep their own pair.
- Native memory (ADR-0151) loads from `.claude/projects/-home-bot/memory`, and Terminay leaves the index out of the context block when it does.

Observed with Claude Code 2.1.336 in an isolated `HOME` with a fake model endpoint:

| Launch | MCP servers | Settings |
| --- | --- | --- |
| current (`--setting-sources "" --strict-mcp-config`) | Terminay's `terminay_bot` only | not loaded |
| neither flag | user `userthing`, and Terminay's `terminay_bot` over a user server of that name | loaded |
| neither flag, `--bare` | Terminay's only | loaded |

- A settings `env.CLAUDE_CODE_SHELL_PREFIX` replaced the process value. It wrapped Terminay's own MCP server too, which then failed. A `--settings '{"env":{…}}'` flag restored the process value. User MCP servers and SessionStart hooks were then launched through the prefix.
- Settings `autoMemoryEnabled: false`, `autoMemoryDirectory` elsewhere, and `env.CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1"` each stopped `MEMORY.md` reaching the model. `--settings` with `autoMemoryEnabled: true`, the native `autoMemoryDirectory` and the env set to `"0"` restored it in each case. Without `--bare`, an API-key launch loaded it.
- Settings `"defaultMode": "bypassPermissions"` did not change the mode set by `--permission-mode`.
- Codex (local CLI): with `~/.codex/config.toml` configuring `notes` and a clashing `terminay_bot`, `codex mcp list` with Terminay's `-c mcp_servers.terminay_bot.*` overrides lists `notes` and Terminay's `terminay-bot-mcp` for `terminay_bot`.
- Without `--bare`, an API key in the environment was used (`apiKeySource: ANTHROPIC_API_KEY`), and its `x-api-key` was sent even with a device login saved in `~/.claude/.credentials.json`.

## Goals / Non-Goals

**Goals:**
- Claude Code work executions load the bot's own MCP servers, settings and `CLAUDE.md`, merged with Terminay's servers, which win on a name clash.
- The same for every sign-in way, including an API key.
- The bot's settings cannot undo the tool-shell credential scrub or native memory.
- Codex keeps loading `~/.codex/config.toml`, under Terminay's `-c` overrides.
- Remember executions keep their lockdown exactly.

**Non-Goals:**
- The host-side agent chat (Pixel) launch. It stays strict.
- Removing the ADR-0151 memory link. It still works. Only its API-key fallback trigger changes.
- Protecting a bot's credential from the bot's own processes. The spec already says same-user bot processes are not isolated from it.
- Any UI for managing a bot's MCP servers.

## Decisions

1. **Drop `--setting-sources ""` and `--strict-mcp-config` from Claude Code work launches; keep `--mcp-config`.** With no `--setting-sources`, Claude Code loads user, project and local settings. In `/home/bot`, project and user both resolve within the bot's home. Alternative: `--setting-sources user` only. Rejected: the issue asks for the normal sources, and in `/home/bot` nothing lies outside the home.
2. **Drop `--bare` from work launches with an API key.** `--bare` is the only flag that still hides user MCP servers, hooks, plugins and `CLAUDE.md`, so keeping it would leave API-key bots unlike every other sign-in. The key still authenticates and still beats a saved login. Alternative: keep `--bare` and pass `--settings ~/.claude/settings.json`. Rejected: it would still miss user MCP servers, hooks, plugins and `CLAUDE.md`.
3. **Pin Terminay's launch settings with `--settings`.** Flag settings take precedence over every settings file. The JSON carries the agent's declared `launchEnvironment`, `TERMINAY_CREDENTIAL_VARIABLES` (names only), and, when the agent declares a native memory location, `autoMemoryEnabled: true`, `autoMemoryDirectory: /home/bot/<location>` and `CLAUDE_CODE_DISABLE_AUTO_MEMORY: "0"`. It holds no secret: per-session tokens and the credential stay in the process environment only, so argv rules hold. Alternative: keep `--setting-sources ""` and only drop `--strict-mcp-config`. Rejected: the issue wants settings, hooks and plugins. Alternative: also pin `ANTHROPIC_BASE_URL` and `apiKeyHelper`. Rejected: a legitimate proxy belongs in the bot's settings, and the credential is not hidden from same-user processes anyway.
4. **Remember launches keep every flag they have today**: `--setting-sources ""`, `--strict-mcp-config`, an empty `--mcp-config`, `--tools ""`, and `--bare` with an API key. Without `--strict-mcp-config` a remember pass would get the bot's own servers, which ADR-0152 forbids. They get no `--settings`.
5. **`launchLoadsNativeMemory` no longer treats an API-key Claude Code launch as one with memory off**, because no work launch runs `--bare` and the pinned settings keep memory on. The predicate keeps its parameters so a future driver can still answer per launch.
6. **Codex needs no flag change.** `codex exec` loads `$CODEX_HOME/config.toml` (default `~/.codex`), and `-c` overrides apply on top. A unit test pins that the launch carries nothing that would skip the file.
7. **The in-image gates mirror the launches and run for each pinned CLI version.** `native-gate.mjs` drops `--bare` and `--strict-mcp-config`, adds the pinned `--settings`, and configures a user-scope server plus a clashing `terminay_bot` in `~/.claude.json`, asserting the init event's servers. `claude-login.mjs` checks API-key sign-in both as a work launch (no `--bare`) and as a remember launch (`--bare`).

## Risks / Trade-offs

- [In Ask me mode, an allow rule or hook in the bot's home approves a tool call without a pending record. One written during an earlier Autonomous run survives a switch to Ask me] → This is the bot's own configuration, as the issue asks. It is visible and editable in Files and Shell. Writing it in Ask me mode is itself a tool call that asks. The approval mode itself cannot be changed by settings.
- [Hooks and configured MCP servers run commands with no approval] → They start through the pinned tool shell, so they get neither the credential variables nor Terminay's runtime tokens, and need a live execution.
- [A bot's settings point `ANTHROPIC_BASE_URL` somewhere else, set `apiKeyHelper` or an auth variable, or set `LD_PRELOAD`/`NODE_OPTIONS`] → The settings can redirect or replace the credential, or run code in the agent's environment. This adds no new exposure: inside the bot image a same-user process reads another's environment (checked: `/proc/<pid>/environ` of a sibling process is readable), the spec already says same-user bot processes are not isolated from the credential, and under ADR-0170 the bot is root in its own container. For the same reason, a root bot could write managed settings, which outrank `--settings`. The pinned settings keep Terminay's own mechanisms working for a bot that does not set out to break them; they are not a boundary against the bot.
- [A broken hook or server, or a deny rule on `mcp__terminay_bot__*`, breaks the bot's sessions] → It is the bot's own configuration and fails the same way when run by hand. A session that cannot post ends through the existing failure handling, which the user sees.
- [`CLAUDE.md` in the home now loads into every session] → Terminay writes none. One the user or bot writes is a standing instruction outside Memories, like any user-configured instruction file.
- [Without `--bare`, an API-key launch does work it skipped before: plugin sync, background prefetches] → This matches every OAuth-token and host-login bot today.
- [Without `--bare`, the pinned CLI (2.1.312) defers MCP tools behind ToolSearch, so a session finds Terminay's tools by searching rather than seeing them listed] → OAuth-token and host-login bots already run this way. The offline gate sets `ENABLE_TOOL_SEARCH=false` only because its fake model cannot search.
- [Name-clash precedence and settings precedence are CLI behaviour] → The in-image gate asserts both for each pinned version.
- [Codex merges `-c mcp_servers.<name>.…` keys into a configured table of the same name] → Terminay sets `command` and `args`, which replace the configured ones. Only an `env` key Terminay does not set could survive, and only for a server deliberately named like Terminay's.

## Migration Plan

Takes effect on the next execution after the server upgrades. No stored state changes. Rollback restores the flags.

## Open Questions

None. ADR-0151's statement that an API-key launch runs `--bare` stops being true, so ADR-0172 supersedes ADR-0151 in part.
