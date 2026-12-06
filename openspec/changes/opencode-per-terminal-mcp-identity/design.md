## Context

Terminay MCP names its caller by the `TERMINAY_CONTROL_TOKEN` the MCP server process inherits from its terminal (ADR-0011's trust boundary; the token is the terminal's capability: reach, approvals, and the default `terminal`). That holds only if the MCP server is a descendant of the agent in that terminal. Claude Code, Codex (with `--no-daemon`, ADR-0081), Grok and Cursor start stdio MCP servers as their own children, so it holds for them.

opencode 2.4 does not. A TUI attaches to a shared background service (`opencode serve --service`) and the service starts MCP servers, once, with the environment of the TUI that started it. On 6 December 2026 five opencode agents in five terminals all acted as session:1: their notes landed on its workflow and `get_workflow` returned its workflow. `~/.config/opencode/opencode.json` also gained a hard-coded `TERMINAY_CONTROL_TOKEN` under the `terminay` entry, in the `mcp.servers` layout. Terminay's installer writes no such variable.

opencode 2.4.2's help lists `--standalone`: "Run with a private server instead of the background service". Checked on this host with the real binary in a scratch HOME: two `opencode --standalone` TUIs with tokens `tok-A` and `tok-B` each started their own MCP child, which saw its own token, and `opencode.json` was not rewritten.

The repository owner approved the fix in chat: launch opencode per terminal with the shared service disabled, as for Codex.

## Goals / Non-Goals

**Goals:**

- Each opencode TUI in a Terminay terminal reaches Terminay MCP as its own terminal.
- opencode's configuration never holds a terminal's control token, and install or repair removes one that is there.

**Non-Goals:**

- Changing how the MCP server authenticates callers, or giving opencode's service a way to forward a per-session token. The boundary stays "the token you inherit".
- Changing opencode run outside Terminay terminals.
- Reworking the OpenCode target's handling of the `mcp.servers` layout beyond removing a token from it.

## Decisions

1. **A terminal command default, `opencode` → `--standalone`.** Same mechanism as Codex: locate the executable, run `--help` bounded, cache by file identity, apply only when `--standalone` appears at the start of a help line. Alternatives: a per-terminal `XDG_DATA_HOME` or server directory (environment default) would also isolate the service but splits opencode's session history and sign-ins per terminal, and opencode documents no such use; forwarding the token per session through the install target (as Codex `env_vars` does) is impossible because the service, not the TUI, starts the MCP server; opencode 2.4.2 reads no environment variable that turns the service off. Boundary: agent observation (ADR-0051), so it needs a new owner-approved ADR.
2. **First-argument exceptions.** opencode 2.4.2 accepts `--standalone` only on its root command and `run`, `mini`, `session`, `models`, `api`, `auth`, `stats`, `reload` and `machine`; `upgrade`, `uninstall`, `acp`, `debug`, `mcp`, `plugin`, `service`, `pair` and `serve` exit 1 with it, and it conflicts with `--server`. The owner chose to leave the flag out before subcommands. A resolution may carry `exceptFirstArguments`; the registry carries them to the shell in `TERMINAY_COMMAND_DEFAULTS`, each as a field prefixed by ASCII GS (0x1d) after the flags, and the shell function compares the user's first argument as data. The opencode default lists every subcommand and alias its help shows except `run` and `mini`, which start an agent with MCP servers, plus `--server`. Reading the list from help means a new subcommand is skipped by default rather than broken. Alternatives: always prepending (breaks the subcommands above), or only bare and flag-first calls (misses `opencode ~/proj` and `opencode run`). Boundary: shell integration stays data-only (ADR-0082); no exception is ever shell syntax.
3. **No harness gate.** The Codex and Claude defaults belong to their status harnesses because they exist for status binding. This one protects the MCP capability boundary, which applies whether or not OpenCode status detection is switched on, so the declaration names no harness, which the extension-platform contract allows. Boundary: ADR-0124's harness gating, widened by ADR-0183.
4. **The locator learns `opencode`, with no override variable.** `AgentExecutable` gains `opencode`, found on PATH, the login shell's PATH, the existing per-user directories and `~/.opencode/bin`, where opencode's installer puts it. Only the command default uses it, so no `TERMINAY_OPENCODE_COMMAND` is added: an override would also have to be declared for the extension child's environment. Boundary: extension child environment, unchanged.
5. **The probe gets a throwaway home.** opencode 2.4.2 creates `~/.config/opencode`, `~/.cache/opencode`, `~/.local/state/opencode` and a log under `~/.local/share/opencode` even for `--help`, and fails on a read-only home. The probe sets `HOME`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME` and `XDG_CACHE_HOME` to a fresh temporary directory and removes it afterwards. Boundary: ADR-0124 rule 6, nothing is written into the user's home.
6. **Strip capability variables, never write them.** The entry builder drops `TERMINAY_CONTROL_TOKEN` and `TERMINAY_CONTROL_SOCKET` (the main spec already forbids a token or socket path in the entry). Status reports an entry that carries either, by key presence, as changed. Install and replace remove them before anything else, even when they then refuse a customised entry. For `mcp.servers`, removal is followed by success with a review message, so Settings, which re-reads status only after a successful replace, shows the entry as unavailable. Values never appear in a message. Boundary: secrets; a token is a credential, so it is removed rather than shown.

## Risks / Trade-offs

- [A future opencode drops or renames `--standalone`] → The probe stops matching and the default stops applying; the token stripping still holds. The E2E fake and the unit tests pin the expected help.
- [`acp`, used by editors, rejects the flag] → `opencode acp` keeps the background service and so the first terminal's identity. Editors normally run it outside Terminay terminals.
- [`opencode -c --server URL`] → Only the first argument is checked, so this still gets `--standalone` and opencode refuses it. `opencode --server URL -c` works.
- [The default is a shell function] → It does not apply when shell integration is off, the shell is not integrated, the user has their own `opencode` alias or function, or opencode is run by absolute path or from a script. Those runs keep opencode's own behaviour, as for Codex.
- [The locator keeps a found path for the activation] → A newer opencode installed earlier on PATH is found on the next activation; a replaced binary at the same path is caught by size and modification time.
- [opencode in Terminay terminals no longer shares sessions with the background service] → Accepted by the owner, as for Codex.
- [opencode persists the token again later] → A token in `environment` would override the inherited one, so status shows changed and repair removes it.

- **Windows** → The agent locator does not try `PATHEXT` suffixes, so it finds no `opencode.exe`, and the default does not apply on Windows servers. The same is true of the Codex and Claude defaults today. Windows support for command defaults is a separate change; the PowerShell integration still honours exceptions, so a future locator fix needs nothing more here.
- **Help drift** → A subcommand hidden from a later help still refuses `--standalone`, so the subcommands opencode 2.4.2 refuses are always exceptions, whatever the help lists.
- **API version** → `exceptFirstArguments` is a contract addition, so the extension API moves to 3.10 and the built-in agents extension requires `^3.10.0`.

## Migration Plan

None. New terminals pick the default up once the extension resolves it. The persisted token is removed when the user installs or repairs the OpenCode registration from Settings, which shows the entry as changed.

## Open Questions

None.
