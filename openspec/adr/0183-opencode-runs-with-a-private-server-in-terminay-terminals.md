# ADR-0183: opencode runs with a private server in Terminay terminals

Status: accepted, supersedes ADR-0124
Date: 2026-12-06
Supersedes: ADR-0124

## Context

ADR-0124, carrying ADR-0081 forward, lets a registered command default add flags or environment to an agent started in a Terminay terminal, as an owner-approved exception to ADR-0051. It approves two defaults, `codex` → `--no-daemon` and `claude` → `CLAUDE_CODE_DISABLE_AGENT_VIEW=1`, and says any new default needs the owner's approval in an ADR.

opencode 2.4 runs MCP servers inside its shared background service (`opencode serve --service`), started with the environment of the first TUI that needs it. Terminay MCP identifies a caller only by the `TERMINAY_CONTROL_TOKEN` its server process inherits from its terminal (ADR-0011), so every opencode agent acted as the first terminal: on 6 December 2026 five agents in five terminals read and wrote session:1's workflow (#943). This is a capability boundary failure, not only a status one. opencode 2.4.2's `--standalone` runs a private server per TUI; checked with the real binary, each TUI's MCP child then inherits that TUI's own token. The repository owner approved launching opencode per terminal with the shared service disabled.

## Decision

1. **ADR-0124 carries forward** unchanged, apart from points 2 to 4 and the approved list below.
2. **A default may name no harness** when it protects a boundary rather than status binding. Such a default is gated by the extension being enabled, the `terminal-command-defaults` permission, and shell integration being on, but not by a harness switch.
3. **A default's flags may be left out before named first arguments.** A resolution that adds flags may name up to 64 first arguments, subcommand words or long options, before which the flags are left out. They reach the shell as data, never as shell code. This keeps a flag that only the root command accepts from breaking the command's subcommands. The field arrives in extension API 3.10.
4. **opencode → `--standalone`**, contributed by the built-in agents extension with no harness. It applies when the installed opencode's `--help`, run with a throwaway home, lists `--standalone`. Its exceptions are the subcommands opencode 2.4.2 refuses the flag before, whether or not help lists them, the other subcommands help lists except `run` and `mini`, and `--server`.
5. **opencode's configuration never holds a terminal's capability.** The OpenCode MCP install target never writes a `TERMINAY_CONTROL_TOKEN` or `TERMINAY_CONTROL_SOCKET` value, reports an entry that carries one as changed, and removes it on install, repair or removal, from both the `mcp.terminay` and `mcp.servers.terminay` layouts. The other targets already write neither.

The approved defaults are:

- `codex` → `--no-daemon` (ADR-0081).
- `claude` → `CLAUDE_CODE_DISABLE_AGENT_VIEW=1` (ADR-0124).
- `opencode` → `--standalone`, except before its subcommands other than `run` and `mini`, and before `--server`.

## Consequences

- Each opencode agent in a Terminay terminal acts as its own terminal through Terminay MCP.
- Inside Terminay terminals opencode does not use or start the background service, so sessions it hosts there are not shared with other opencode clients. The owner accepted this.
- If opencode loses `--standalone`, the default stops applying and the identity problem returns for that version; the token removal still holds.
- `opencode acp` and other subcommands keep the background service and so the identity of the terminal that started it. Only the TUI, `run` and `mini` are isolated.
- Like every command default, it does not apply when opencode is started by absolute path, from a script, through the user's own alias or function, or in a shell without integration.
- Any further default, for any agent, command, flag, or variable, still needs the owner's approval in an ADR.
