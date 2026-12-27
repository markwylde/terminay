# Codex copies reach the viewing device

## Why

Selecting text in Codex CLI in a remote Terminay terminal reports success, but the viewing device's clipboard keeps its old contents, so a user can paste a stale command (#1690).

Codex 0.180.0 copies to the server's X11 display and emits OSC 52 only if that fails, unless it detects SSH, tmux, Rex, or an "attachable session" (`HERDR_ENV=1` or a non-empty `HC_TERMINAL_ID`). A Terminay terminal matches none of these.

## What Changes

- In Terminay terminals, `codex` runs with `HC_TERMINAL_ID=terminay`, so it copies natively and also sends OSC 52.
- The variable is given to the `codex` command only, both in integrated shells and on the line the Codex launcher types.
- `DISPLAY`, SSH variables, the device opt-out, write-only behaviour and replay protection are unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `builtin-agents-extension`: the Codex command default marks the session as attachable.
- `extension-platform`: a command default can set environment for its command alone.
- `shell-profiles-and-terminal-launch`: integrated shells and launcher lines apply it.

## Impact

`extensions/builtin-agents`, `packages/extension-api` (3.11), the server's command default registry, the launcher command line, and the bash, zsh, fish and PowerShell integration.
