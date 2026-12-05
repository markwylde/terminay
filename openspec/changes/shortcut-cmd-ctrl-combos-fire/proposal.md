## Why

A user can record a shortcut that holds both Cmd and Ctrl on macOS (for
example ⌘⌃K), or both Ctrl and the Windows/Super key on Windows and Linux. The
recorder accepts it and Settings shows it, but pressing it never runs the
command: the keys go to the terminal instead (#748).

The recorder writes the platform's primary modifier as `CmdOrCtrl` and the
other one as `Ctrl` (macOS) or `Meta` (Windows/Linux). The matcher only treats
`CmdOrCtrl` as pressed when the primary key is down *and the other one is up*,
so any shortcut that names both can never match. The same matcher also splits
the accelerator on every `+`, so a recorded shortcut on the `+` key
(`CmdOrCtrl++`) never matches either.

## What Changes

- The shortcut matcher checks each physical modifier on its own: on macOS,
  Command is held exactly when the shortcut names `CmdOrCtrl`, and Control
  exactly when it names `Ctrl`; on Windows and Linux, Control is held exactly
  when it names `CmdOrCtrl`, and Meta exactly when it names `Meta`.
- A binding in the other platform's spelling (`Meta` on macOS, `Ctrl` on
  Windows and Linux, without `CmdOrCtrl`) still fires nothing, so no
  hand-written binding starts taking over system keys.
- The matcher and shortcut labels read the accelerator with the same
  `+`-aware splitting and key aliases the recorder uses, so a shortcut on the
  `+` key fires and shows its key.
- ⌘Q stays reserved on macOS however it is written (`CmdOrCtrl+Q`, `Meta+Q`
  or `CmdOrCtrl+Meta+Q`): it never runs a shortcut command and is never given
  to a native menu item.
- An extra held modifier still stops a shortcut from firing.
- A unit test reproduces the bug over every recordable modifier combination.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: adds a requirement that a
  recorded keyboard shortcut fires on its exact keys, including combinations of
  Command and Control (macOS) or Control and Meta (Windows/Linux), and that ⌘Q
  stays reserved on macOS however it is written.

## Impact

- `src/keyboardShortcuts.ts` (`eventMatchesAccelerator`,
  `isReservedSystemAccelerator`, `getCommandShortcutLabel`), used by
  `src/App.tsx`, `electron/main.ts` (window input dispatch and native menu
  accelerators) and Settings labels.
- New test `src/keyboardShortcuts.test.ts`, run by `npm run test:workspace-models`.
- No settings format, protocol or UI change; stored shortcuts are unchanged.
