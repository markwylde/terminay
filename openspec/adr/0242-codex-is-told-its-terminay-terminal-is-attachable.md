# ADR-0242: Codex is told its Terminay terminal is attachable

Status: accepted, supersedes ADR-0183
Date: 2026-12-27
Supersedes: ADR-0183

## Context

Codex copies to the server's clipboard and sends OSC 52 only when that fails, unless it detects SSH, tmux, Rex, or an attachable session. A Terminay terminal is attachable, but Codex does not know Terminay and has no setting that asks for OSC 52 (openai/codex#53208). ADR-0183 requires the owner's approval, in an ADR, for any new command default variable. The owner approved this one.

## Decision

1. **ADR-0183 carries forward** unchanged, apart from the points below.
2. **A default may set environment for its command alone** (`commandEnvironment`, extension API 3.11). It is applied by the integrated shell's function and on a launcher's typed line, never to the shell itself.
3. **`codex` also gets `HC_TERMINAL_ID=terminay`**, a marker Codex reads for Herdr's `hc` terminals.

The approved defaults are:

- `codex` → `--no-daemon`, with `HC_TERMINAL_ID=terminay` for that command.
- `claude` → `CLAUDE_CODE_DISABLE_AGENT_VIEW=1`.
- `opencode` → `--standalone`, except before its subcommands other than `run` and `mini`, and before `--server`.

`SSH_TTY` is not used because it changes sign-in, paste and link behaviour. `HERDR_ENV` is not used because Herdr refuses to start under it. The variable is not set on every terminal because it names another product.

## Consequences

- Codex copies reach the viewing device.
- Terminay depends on an undocumented Codex check, and programs Codex starts inherit the marker.
- Codex is not asked whether it reads the variable.
- When Codex offers a setting or recognises Terminay, a new ADR replaces point 3.
- Any further default, for any agent, command, flag, or variable, still needs the owner's approval in an ADR.
