## Why

A shell prompt that reports its working directory pops a Terminay notification
on every prompt (Gitea #739). pwsh, oh-my-posh and starship send the ConEmu /
Windows Terminal sequence `OSC 9;9;<cwd>` each time the prompt is drawn, so an
unfocused terminal raises attention after every command.

Both OSC 9 decoders — the server's activity parser
(`packages/server-core/src/activity/parser.ts`) and the desktop's
`electron/terminalSignalParser.ts` — treat every OSC 9 payload other than
`9;4` progress as an iTerm2-style `OSC 9;<message>` notification. ConEmu
defines numeric OSC 9 subcommands `1` to `12` (sleep, message box, tab title,
progress, wait, GuiMacro, run, environment, working directory, xterm mode,
comment, prompt start). None of them is a notification.

## What Changes

- An OSC 9 payload whose first `;`-separated field is exactly one of the ConEmu
  subcommand numbers `1`–`12` is a ConEmu subcommand. `4` is decoded as
  progress, as today; every other subcommand is ignored and never becomes a
  notification or attention.
- A malformed `9;4` payload is ignored by both decoders. The desktop decoder
  no longer turns it into a notification, which the spec already forbids, and
  validates progress exactly as the server does.
- `OSC 9;<message>` stays a notification for any other message, including one
  that starts with a number but is not exactly a subcommand number (for
  example `OSC 9;10 files changed` or `OSC 9;42`).
- No protocol, setting or UI change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-activity-signals`: "OSC 9;4 progress signal" says a malformed
  `OSC 9;4` is ignored; "Notifications and bell" excludes ConEmu OSC 9
  subcommands rather than only `OSC 9;4`; adds the requirement "ConEmu OSC 9
  subcommands".

## Impact

- `packages/server-core/src/activity/parser.ts` — `decodeOsc9`.
- `electron/terminalSignalParser.ts` — the OSC 9 handler.
- Tests: `packages/server-core/test/activity-parser.test.mjs`,
  `packages/server-core/test/notification-manager.test.mjs`,
  `scripts/terminal-signal-parser.test.mjs`.
