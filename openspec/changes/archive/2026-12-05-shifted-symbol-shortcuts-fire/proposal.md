## Why

In a web or remote client, pressing ⌘⇧- or ⌘⇧\ (Ctrl+Shift+- or Ctrl+Shift+\
on Windows and Linux) does nothing, although those are the default shortcuts
for splitting a terminal horizontally and vertically (#750). The same happens
in Desktop for any such shortcut whose command has no native menu item.

The cause: with Shift held, the key press reports the shifted character (`_`
or `|`), and the shortcut matcher compares that with the `-` or `\` the
shortcut names, so it never matches. Desktop project windows hide the bug
because their native menu owns the accelerator.

## What Changes

- A shortcut that names Shift and another modifier with a symbol or digit key
  fires when the user presses the key in that character's US-layout position
  and that key reports the US shifted character. On other layouts, and for
  bare Shift bindings, matching is unchanged.
- If one command's shortcut matches the reported character and another's
  matches only the key position, the first runs.
- Desktop's window input dispatch gives the matcher the key position too, so
  Desktop commands without a native menu item behave like web clients, and it
  runs a command once per press rather than once per key repeat, as the
  renderer already does.
- Modifier rules are unchanged: Shift must still be held exactly when the
  shortcut names it, and an extra modifier still stops a match.
- A unit test reproduces the bug for both default split shortcuts on both
  platforms.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: adds a requirement that a
  shortcut naming Shift with a symbol or digit key fires on the key in that
  character's US-layout position.

## Impact

- `src/keyboardShortcuts.ts` (`eventMatchesAccelerator`,
  `findCommandForKeyboardEvent`), used by `src/App.tsx` and `electron/main.ts`.
- `electron/main.ts` `bindAppShortcuts` forwards the input's key position and
  skips key repeats.
- `src/keyboardShortcuts.test.ts`, already run by `npm run test:workspace-models`.
- No settings format, protocol or UI change; stored shortcuts are unchanged.
