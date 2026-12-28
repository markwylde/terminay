# Terminay built-in agents extension

`terminay-builtin-agents` (`com.terminay.builtin-agents`) is Terminay's official
extension for coding agents. It does three things:

- It reports every live Claude Code, Codex, Grok, oh-my-pi, and Antigravity
  session on the server's machine to Terminay's **Agents** panel.
- It registers the Terminay MCP server with Claude Code, Codex, Cursor CLI,
  Antigravity CLI, Grok, and OpenCode from **Install Terminay MCP**.
- It runs agent chats, such as Pixel's, with the user's installed Claude Code
  or Codex.

It is an ordinary ESM Node.js package that uses only `@terminay/extension-api`
and Node.js. It does not import Terminay Server Core, Electron, or renderer code.

## Chat providers

Two chat providers, `com.terminay.builtin-agents/claude-code` and
`com.terminay.builtin-agents/codex`, run the turns of Terminay's agent chats
(ADR-0067). Each starts the agent the user already installed and signed in to:

- **Claude Code** runs one `claude -p` process per session in streaming-JSON
  mode, with `--tools ""`, `--setting-sources ""`, `--strict-mcp-config`, only
  the MCP server Terminay supplies (its tools pre-allowed, since Terminay's own
  permission policy decides them), `--permission-prompts none`, and
  `--no-session-persistence`. Stop sends the stream-json interrupt.
- **Codex** runs one `codex app-server` per session with hooks, browser use,
  computer use and apps off, and one ephemeral thread in a read-only sandbox
  with the `untrusted` approval policy. The user's own MCP servers are disabled
  by name and Terminay's is added with its tools pre-approved. Every command,
  file-change and permission request is declined.

Neither writes to `~/.claude` or `~/.codex`. Each finds its CLI from
`TERMINAY_CLAUDE_CODE_COMMAND` / `TERMINAY_CODEX_COMMAND` (absolute paths), the
server's `PATH`, the login shell's `PATH` (read once per activation), and the
usual per-user install directories, including nvm's. A missing CLI reports
`not_installed`; a signed-out one reports `not_signed_in` and names `claude` or
`codex login`.

`test/chat-conformance.test.mjs` runs one real turn per installed agent when
`TERMINAY_CHAT_CONFORMANCE=1`.

## Detection

All detection is done by [`@markwylde/all-your-agents`](https://github.com/markwylde/all-your-agents),
pinned to exactly **1.8.2**. The extension runs one library instance with the
providers of the switched-on harnesses. It has no journal parser, process
matcher, status inference, or timer of its own, and it never polls.

| Harness id | Name | Library provider |
| --- | --- | --- |
| `claude-code` | Claude Code | `claude-code` |
| `codex` | Codex | `codex-cli` |
| `grok` | Grok | `grok-build` |
| `oh-my-pi` | oh-my-pi | `oh-my-pi` |
| `antigravity` | Antigravity | `antigravity-cli` |
| `opencode` | OpenCode | `opencode` |

OpenCode 2 cannot be detected from outside its terminal: one shared daemon owns
every session, and only the TUI's own OSC 7501 program status records say which
session it shows. Terminay forwards those records to the extension (see
[Terminal records](#terminal-records)), and the extension hands them to the
library, which binds the session to the OpenCode TUI's pid. Set `OPENCODE_DB`
on the server to point the library at a non-default database.

### Capability matrix (all-your-agents 1.8.2)


| Agent | Live detection | Status | Waiting for | Titles | Model | Tools | Turn outcome | Subagents | Transcript | History | Print mode |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟠 ¹ |
| Grok Build | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟠 ² | 🟠 ³ | 🟢 | 🟢 | 🟢 | 🟠 ⁴ |
| Codex CLI | 🟢 | 🟢 | 🔴 ⁵ | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| oh-my-pi | 🟢 | 🟢 ⁶ | 🟠 ⁷ | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟠 ⁸ |
| AntiGravity CLI | 🟢 ⁹ | 🟢 ⁹ | 🟢 ⁹ | 🟢 ⁹ | 🟢 ⁹ | 🟢 ⁹ | 🟢 ⁹ | 🟢 ⁹ | 🟢 ⁹ | 🟠 ⁹ | 🟢 ⁹ |
| OpenCode | 🟠 ¹⁰ | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 | 🔴 ¹¹ | 🟢 | 🟢 | 🔴 ¹¹ |

🟢 full · 🟠 partial · 🔴 none. Subagents covers start, end, background and nested.

1. `claude -p` writes no live index entry, so a print-mode run appears in history only.
2. Grok's `tool_started` carries no call id, so the current tool is identified by name. Two tools with the same name running at once show as one.
3. A failed turn is reported as `failed`, but Grok records no error message for it, so `activity.error` is usually empty.
4. `grok -p` registers as live only when `GROK_TRACK_HEADLESS` is set. Otherwise it appears in history only.
5. Codex does not persist approval requests, so a session blocked on an approval reads as `running`. A launched Codex with no prompt yet has no rollout. A `/resume` after watch started appears on its first append. A VS Code thread unloaded without touching another file stays listed until the next event for that pid.
6. omp writes no transcript until the first reply of a new session ends. That first turn is read from omp's prompt history, which needs SQLite: Node ≥ 22.13, or your own `sqlite` reader. Without it a new session reads `idle` until its transcript appears.
7. A pending `ask` tool reads `waiting`. Permission approvals never reach disk, so a session blocked on one reads `running` (omp's default approval mode asks for none).
8. omp names a run after the terminal on its stdin, in print mode too: `omp -p` typed in a terminal is live and reads `interactive`. Piped or detached, it has no terminal and appears in history only. Nothing on disk marks a run `headless`.
9. AntiGravity CLI supports agy 1.5.5 SQLite sessions, including live print runs, approvals/questions, models, tools, turn outcomes and nested/background subagents. SQLite and holder probes are required for live detection. Older binary `.pb` history uses generated text logs when present, with reduced metadata. `kind` remains unset because the persisted state does not identify interactive versus print mode.
10. OpenCode 2 is live only in a Terminay terminal, which answers its OSC 7501 query and forwards its records, and only from the first turn the TUI reports: a session opened and left idle is not shown. The pid comes from one-time `tty` and `holders` probes; with two OpenCode TUIs on one terminal it cannot be told apart, and the session is not shown. A session the TUI switched away from stays listed until the TUI exits. Reading `opencode.db` needs SQLite (Node ≥ 22.13).
11. OpenCode child sessions (subagents) and `opencode run` print sessions are not reported.

The library reports `waiting` both for a session blocked on the user and for one
whose turn has ended while background work it started is still running
(`waitingFor` `shell`, `monitor`, `task`, or `subagent`). Terminay's `waiting`
means the user is needed, so the extension reports the second kind as `running`.

Terminay shows what the library knows and nothing more. Gaps are fixed in the
library, not here.

## Harness switches

Settings → Extensions shows one switch per harness under this extension. When
the enabled set changes, the extension stops the library, restarts it with only
the enabled providers, and publishes a reset of the live sessions. Switching
agent status off, or disabling the extension, stops the library and releases
every file and process watch it held.

## Terminal records

Terminay hands this extension one thing from its terminals: the OSC 7501
program status records a program writes, other than the capability query, each
with an opaque terminal id and the terminal's shell pid, and a notice when the
terminal ends (extension API 3.9, under `agent-observation`). No other terminal
output reaches it. Each library instance subscribes once, attaches a terminal on
its first record, passes every payload to the library unread, and closes the
terminal's handle on its notice. A harness switched on later receives each
running terminal's current records first.

## What crosses to Terminay

Only live sessions (those with a process id and an absolute working directory)
are published. Each snapshot carries:

- the session id, the harness id, the process id, and the working directory
- the effective title and the model
- the status (`running`, `waiting`, or `idle`) and what a waiting session waits for
- the current tool's name, the last turn's outcome and end time, and a failed turn's error message
- subagents: id, parent id, type, title, and status

Every string is bounded to the SDK limits. Transcripts, prompts, assistant text,
tool input and output, event streams, and raw provider records never leave the
extension process. A library failure is reported as a typed diagnostic
(`provider-error` or `listener-error`) naming only the provider, never a path or
conversation content.

Terminay, not this extension, decides which project a session belongs to (its
working directory is inside the project or one of its Git worktrees) and which
terminal it runs in (its process descends from that terminal's shell). The
library reads only the server account's own provider homes, so the sessions
shown are that account's.

## MCP install targets

Each target writes the `terminay` entry with exactly the command, arguments,
and environment the host supplies, atomically, and refuses to overwrite a
Terminay entry the user changed. Targets work whether or not their harness is
switched on.

| Target id | Client | Configuration file |
| --- | --- | --- |
| `com.terminay.builtin-agents/claude-code` | Claude Code | `~/.claude.json` |
| `com.terminay.builtin-agents/codex` | Codex | `~/.codex/config.toml` |
| `com.terminay.builtin-agents/cursor` | Cursor CLI | `~/.cursor/mcp.json` |
| `com.terminay.builtin-agents/antigravity` | Antigravity CLI | `~/.gemini/config/mcp_config.json`, the file `agy mcp` manages; no other file under `~/.gemini/` is read or written |
| `com.terminay.builtin-agents/grok` | Grok | `$GROK_HOME/config.toml`, else `~/.grok/config.toml` |
| `com.terminay.builtin-agents/opencode` | OpenCode | `~/.config/opencode/opencode.json` or `opencode.jsonc`, whichever exists |

## Platforms

macOS and Linux, as the library supports. The host passes these variables to
the extension when they are set on the server: `CLAUDE_CONFIG_DIR`,
`CODEX_HOME`, `GROK_HOME`, `PI_CONFIG_DIR`, `PI_CODING_AGENT_DIR`,
`OPENCODE_DB`, `XDG_DATA_HOME`, and `XDG_STATE_HOME`.

The library's optional native dependency, `koffi`, ships with the extension as
prebuilt binaries and gives kqueue/pidfd process-exit watches, so a session
closes as soon as its agent exits. Where it cannot load, the extension keeps
running on the library's file-change re-validation and reports one
`process-watch-degraded` diagnostic; a closed agent then disappears on its
next file change.

## Development

```sh
npm run compile --workspace terminay-builtin-agents
npm test --workspace terminay-builtin-agents
npm run test:packed --workspace terminay-builtin-agents
```

The session-source tests drive the library's own fixture drivers
(`@markwylde/all-your-agents/testing`) through the public extension testing
harness. The MCP tests write into temporary home directories. The packed test
inspects the real npm tarball and activates it against a real process.

## Bot adapters

Bots use pinned native CLIs installed only when the server builds its local image:

- `@openai/codex@0.180.0`
- `@anthropic-ai/claude-code@2.1.358`

The API 3.12 `native-cli-v1` contribution names a supported driver and exact runtime version. Terminay owns command assembly, model flags, event translation and process lifecycle. Default leaves model selection to the CLI. Codex runs Autonomous only; Claude supports both Autonomous and native host-controlled Ask me. These registrations are independent of observation, harness switches, terminal launchers and chat providers.

The host gets the Model choices from the installed CLIs. Codex reports its
catalog through `codex debug models`. Claude Code reports choices during
stream initialization. Stopped bots use the local image's offline catalog.
After changing the pins, update the bot image to get the new CLIs.

Every bot signs in with its own credential; nothing is shared with the server
account's logins. Codex declares native API-key authentication,
Autonomous-only operation, an ephemeral credential store with credential
variables excluded from shell environments, and a device sign-in, **Sign in with
ChatGPT** (`codex login --device-auth`, `codex logout`), whose own
`.codex/config.toml` switches to `cli_auth_credentials_store = "file"` so the
login is kept in that bot's home. Claude sets `CLAUDE_CODE_MAX_RETRIES=0` and
offers **Sign in with Claude** (`claude auth login --claudeai`, `claude auth
logout`), as well as `claude setup-token` sign-in tokens and Anthropic API keys.
The sign-in terminal shows a browser URL and accepts the authorization code
returned by the browser; no container callback port needs forwarding. Claude
keeps its login in `/home/bot/.claude/.credentials.json` with mode `0600` on the
bot's persistent home volume. Claude owns refresh and locking across the bot's
executions. An idle inference process is not retained for this purpose, and an
expired or revoked login can require signing in again. The bot and its tools can
read its saved login. A user can copy a ChatGPT login once from another built-in Codex bot on this
server. The bots keep separate files. Token rotation can require signing in
again. No server account login is copied.
The selected credential method governs each new execution, even when another
credential remains saved.

Run the offline adapter checks with `TERMINAY_BOT_CONFORMANCE=1 npm run test:built-in-extensions`. They require
an existing `terminay-bot:local` image with these exact adapters. Set
`TERMINAY_BOT_ENGINE=podman` to use Podman instead of Docker. The checks run with
network disabled and a fake endpoint inside the container. With no opt-in they
skip without invoking an engine. Set `TERMINAY_BOT_CONFORMANCE_IMAGE` to test a
separately tagged freshly built image without replacing the default bot image. They never build or pull an image.

`npm run test:bots:credentials` is a separate opt-in owner check, excluded from
CI. Its safety check requires a freshly created throwaway home below the system
temporary directory and rejects real homes, aliases, and agent-home overrides.
See `scripts/bot-credentials.mjs` for the required environment. Never use a
personal CLI login; the refresh checks require dedicated test accounts.
