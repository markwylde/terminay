# ADR-0242: Codex is told its Terminay terminal is attachable

## Status

Accepted

## Context

Codex copies to the server's clipboard and sends OSC 52 only when that fails, unless it detects SSH, tmux, Rex, or an attachable session. A Terminay terminal is attachable but Codex does not know Terminay, and has no setting that asks for OSC 52 (openai/codex#53208).

## Decision

The Codex command default sets `HC_TERMINAL_ID=terminay` for the `codex` command alone, a marker Codex reads for Herdr's `hc` terminals. Command defaults gain `commandEnvironment` for this.

`SSH_TTY` is not used because it changes sign-in, paste and link behaviour. `HERDR_ENV` is not used because Herdr refuses to start under it. The variable is not set on every terminal because it names another product.

## Consequences

Codex copies reach the viewing device. Terminay depends on an undocumented Codex check, and programs Codex starts inherit the marker. When Codex offers a setting or recognises Terminay, a new ADR replaces this one.
