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

`packages/server-core/test/terminal-clipboard-sender-routing.test.mjs` (uncommitted in the worktree) resolves a real Terminay launch with `DISPLAY=:786` and applies Codex's routing rule. On unchanged code:

```
node --test --test-force-exit --test-timeout=120000 test/terminal-clipboard-sender-routing.test.mjs
✖ a Codex-like sender in a Terminay terminal with a working DISPLAY emits OSC 52
  + 'native-first'
  - 'osc52'
```

The test must move to the command-default path when implemented, since the recommended option scopes the variable to `codex`.

## Decision needed

Every fix that works today tells Codex something it was built to hear from another product.

| Option | Works now | Cost |
| --- | --- | --- |
| A. `HC_TERMINAL_ID` for `codex` only (recommended) | yes | Terminay claims the `hc` marker and relies on an undocumented Codex check; needs a per-command environment in the extension API; covers only `codex` typed in an integrated shell |
| B. `HC_TERMINAL_ID` in every terminal | yes | Much smaller and covers scripts too, but every program sees the marker |
| C. Upstream: Codex recognises Terminay (with #1664) | no | Clean; waits for a Codex release |
| D. `SSH_TTY` for `codex` only | yes | Pretends to be SSH, which also changes X11 forwarding, links and inline-screen probing |

A, with C requested upstream as its replacement, is the recommendation. `HC_TERMINAL_ID` is preferred to `HERDR_ENV=1` because Herdr tooling treats the latter as permission to drive `herdr`.

## Goals / Non-Goals

**Goals:** a new Codex selection reaches the viewing device, in fresh and reattached sessions.

**Non-Goals:** other programs; changes to the OSC 52 parser; mirroring the server clipboard.

## Risks / Trade-offs

- Codex may rename or widen the marker → the routing test records the rule it depends on; C removes it.
- An "attachable" Codex also stops treating the session as a local desktop. It already does for a terminal with no recognised `TERM_PROGRAM`.
- Programs Codex starts inherit the variable.
- A `codex` started by a script, by path, or in a shell without integration is not covered.
