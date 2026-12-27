# Design

## Context

Verified with the installed Codex 0.180.0 in a pseudo-terminal against a private Xvfb display, selecting the header by mouse. Every run reported "Copied 26 chars to host clipboard".

| Added to Terminay's environment | OSC 52 sent |
| --- | --- |
| nothing (today) | no |
| `TERM_PROGRAM=Terminay` (#1664) | no |
| `HC_TERMINAL_ID=x` | yes |
| `HERDR_ENV=1` | yes |
| `SSH_TTY=/dev/pts/0` | yes |

Codex has no setting or flag for its clipboard mode (`tui/src/terminal_capabilities.rs`). Paste on a Mac was not tested.

### Reproduction

`packages/server-core/test/terminal-clipboard-sender-routing.test.mjs` runs a sender with Codex's routing rule in an integrated bash, and on a launcher line, with `DISPLAY=:786`. With `packages/server-core/src` as on `main`:

```
node --test --test-force-exit --test-timeout=120000 test/terminal-clipboard-sender-routing.test.mjs
✖ a Codex-like sender typed in a Terminay shell with a working DISPLAY emits OSC 52
  + 'COPY:native-first DISPLAY=:786'
  - 'COPY:osc52 DISPLAY=:786'
```

## Decision

Set `HC_TERMINAL_ID` for `codex` only (chosen by the maintainer over: the same variable in every terminal, waiting for upstream, and `SSH_TTY`).

- An applying command default resolution gains `commandEnvironment` (extension API 3.11), validated like `environment`.
- `TERMINAY_COMMAND_DEFAULTS` carries each variable as a field marked with ASCII FS (`\x1c`), `NAME=value`, read as data only. bash, zsh and fish run the command through `env NAME=value`; PowerShell sets the variable around the call and removes it afterwards.
- A variable the shell already has is left as the user set it.
- A launcher types Codex's full path, which skips the shell function, so the typed line carries the variable: `command env 'NAME=value' …` in POSIX shells and fish (plain `env` in others, such as csh), `try`/`finally` around the call in PowerShell, nothing for `cmd.exe`. Putting it in the terminal's environment was rejected: every program in that shell would inherit it. A value set only by a startup file is overridden on this line.
- The value is the constant `terminay`: Codex only checks that it is non-empty.

`HC_TERMINAL_ID` is preferred to `HERDR_ENV=1`: Herdr refuses to start in a shell carrying the latter ([openai/codex#53208](https://github.com/openai/codex/issues/53208)). Codex added the former for Herdr's `hc` terminals ([openai/codex#65422](https://github.com/openai/codex/issues/65422)). #53208 asks for a setting that would replace this; no release has it.

## Goals / Non-Goals

**Goals:** a new Codex selection reaches the viewing device, in fresh and reattached sessions.

**Non-Goals:** other programs; changes to the OSC 52 parser; mirroring the server clipboard.

## Risks / Trade-offs

- Codex may rename or widen the marker → the routing test records the rule it depends on; an upstream setting removes it.
- An "attachable" Codex also stops treating the session as a local desktop. It already does for a terminal with no recognised `TERM_PROGRAM`.
- Programs Codex starts inherit the variable.
- A `codex` started by a script, by path, or in a shell without integration is not covered.
- The variable is tied to the `--no-daemon` check: a later Codex that drops that flag loses both.
- Codex is not asked whether it reads the variable, unlike the Claude Code environment default.

## Boundaries

- Extension to shell (ADR-0082): names and values travel as data and are validated by the host and the shell.
- Agent observation exception (ADR-0051): one more approved variable, recorded in ADR-0242.
- An extension may name any upper-case variable except `TERMINAY_*`, as it already may for shell environment; extensions are trusted server code.
- OSC 52 stays write-only, live-only and device opt-out (ADR-0112).
