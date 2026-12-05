## Context

The server decodes PTY output into activity signals in
`packages/server-core/src/activity/parser.ts`. `decodeOsc9` returns progress for
`4;<state>[;<pct>]`, `null` for malformed progress, and
`{ kind: 'notification', body }` for everything else. The activity service turns
a notification into terminal attention, which the notification manager
publishes as an `attention` notification after its settle period.
`electron/terminalSignalParser.ts` holds the same rule for a headless-xterm
decoder, and additionally reports malformed `9;4` as a notification. Nothing in
the app imports it today; only its test does. The server path is the one that
fixes #739; the desktop decoder is changed only to keep the two in step.

Reproduction on unchanged code: `parseTerminalSignals("\x1b]9;9;C:\\Users\\me\\project\x07")`
returns `[{ kind: 'notification', body: '9;C:\\Users\\me\\project' }]`, and the
same bytes fed to `TerminalActivityService` publish an `attention` notification
after 5 seconds.

The change is inside the server's output parser and the desktop's observer. It
crosses no process, protocol or security boundary: terminal output stays
untrusted data decoded into typed signals (ADR 0056, ADR 0061), and only fewer
signals result.

## Goals / Non-Goals

**Goals:**

- No ConEmu OSC 9 subcommand (`1`–`12`) produces a notification or attention.
- `OSC 9;<message>` notifications keep working for ordinary messages.
- Both decoders follow one rule, so the unused desktop decoder cannot
  reintroduce the bug if it is wired up again.

**Non-Goals:**

- Acting on the subcommands: `9;9` is not used as the terminal's working
  directory, `9;12` is not a prompt marker, `9;2` is not shown as a message
  box. Each can be its own change.
- Sharing one decoder between the desktop and the server.

## Decisions

- **A subcommand is an exact match of the first field against `1`–`12`.** The
  test is `/^(?:[1-9]|1[0-2])$/` on the text before the first `;` (or the whole
  payload when there is none). So `9;9;<cwd>`, `9;12` and `9;1;500` are
  subcommands, while `9;10 files changed`, `9;042` and `9;42` are messages.
  Alternative considered: any leading digit means a subcommand. Rejected:
  it would swallow plain messages that start with a number.
- **Unknown subcommands are dropped, not passed through as text.** The issue's
  suggested fix. A message box (`9;2`) could be argued to be a notification,
  but ConEmu treats it as a modal dialog request, and showing program-supplied
  text is outside the fallback contract, which only sets attention.
- **Malformed `9;4` is dropped by both decoders.** The spec already says
  `OSC 9;4` is never a notification. The desktop decoder also takes the server's
  validation (digits-only state, percentage `0`–`100`, no trailing field), so
  the two accept the same progress payloads. The "OSC 9;4 progress signal"
  requirement now says a malformed `9;4` is ignored.

## Risks / Trade-offs

- [A program that sends a one-word numeric notification such as `OSC 9;3`
  loses it] → Such a payload is indistinguishable from a ConEmu subcommand; the
  ConEmu reading is the one shells emit in practice.

- [Turn detection that relies on notifications] → The spec's legacy Codex
  interpreter profile treats a notification as a turn boundary, but no such
  interpreter exists in code; the reducer's `notification` case is the only
  consumer. Codex sends `OSC 9;<text>`, never `9;1`–`9;12`, so it is unaffected.
  A `9;9` report no longer marks a session's activity as structured, so the
  raw-output fallback still applies to a shell that only reports its directory.

## Migration Plan

None. Parser-only; no stored state.

## Open Questions

None.
