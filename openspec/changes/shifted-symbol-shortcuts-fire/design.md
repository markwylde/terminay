## Context

`src/keyboardShortcuts.ts` records shortcuts (`acceleratorFromKeyboardEvent`)
and matches key presses against them (`eventMatchesAccelerator`,
`findCommandForKeyboardEvent`). The renderer (`src/App.tsx`, a capture-phase
`keydown` handler) runs the matcher in every client. Desktop's privileged main
process runs it too in `bindAppShortcuts` (`before-input-event`), which is
what dispatches shortcuts in windows without a native menu (Windows and Linux
secondary windows, including terminal pop-outs) and for commands that have no
native menu item. Project windows also give accelerators to native menu items.

The matcher compares the accelerator's key with `event.key`. With Shift held,
`event.key` is the shifted character, so `CmdOrCtrl+Shift+-` (a default) never
matches: the event says `_`. Desktop project windows hide the bug because the
native menu item owns the accelerator; web clients, remote clients and
menu-less Desktop windows have no such item.

## Goals / Non-Goals

**Goals:**

- `CmdOrCtrl+Shift+-` and `CmdOrCtrl+Shift+\` fire in web and remote clients,
  on macOS and on Windows/Linux.
- Any shortcut that names Shift and another modifier with a symbol or digit
  key fires the same way, including in Desktop for commands that have no
  native menu item.
- Shortcuts recorded on the shifted character keep firing, and win over the
  key-position match in the shared matcher.

**Non-Goals:**

- Changing how shortcuts are recorded, stored, labelled or validated. The
  recorder still writes the shifted character it sees (`CmdOrCtrl+Shift+_`),
  which already round-trips through `event.key`. The Settings duplicate-binding
  badge still compares accelerator strings, so it does not flag
  `CmdOrCtrl+Shift+_` against `CmdOrCtrl+Shift+-`; that is pre-existing.
- Making non-US layouts fire these shortcuts by position. The fallback only
  applies when the key reports its US shifted character, so on another layout
  matching stays on the reported character, as before. `IntlBackslash` (the
  extra ISO key) and numpad keys are not mapped: the numpad already reports
  `-` and digits with Shift held.
- Dockview terminal pop-out windows (`public/popout.html`) do not handle
  `menu.command`, so a shortcut dispatched by main to one is dropped; that is
  pre-existing and applies to every shortcut there.
- Shortcuts without Shift, and Option-composed characters on macOS: they keep
  matching on `event.key` only, as before.
- The order in which macOS native menus claim accelerators. In a Desktop
  project window on macOS the native menu sees a key equivalent first, so the
  character-over-position preference applies to the shared matcher only.
- Electron end-to-end coverage: both dispatchers call the same pure matcher,
  which the unit test covers, and a source check pins the Desktop call site.

## Decisions

**Fall back to the key position only for a Shift shortcut with another
modifier, on a US symbol or digit key that reports its US shifted
character.** A fixed table maps each `event.code` to the characters its key
types on a US layout without and with Shift: `Minus` → `-`/`_`, `Equal` →
`=`/`+`, `BracketLeft` → `[`/`{`, `BracketRight` → `]`/`}`, `Backslash` →
`\`/`|`, `Semicolon` → `;`/`:`, `Quote` → `'`/`"`, `Comma` → `,`/`<`,
`Period` → `.`/`>`, `Slash` → `/`/`?`, `Backquote` → `` ` ``/`~`, and
`Digit0`–`Digit9` → the digit and its US symbol. The matcher accepts an event
when its modifiers match and either `event.key` equals the shortcut's key, or
the shortcut names Shift and another modifier, its key is the table's
unshifted character for `event.code`, and `event.key` is the table's shifted
character. `code` is optional on the matcher's event type, so callers that do
not supply it behave as before.

Requiring the US shifted character keeps the fallback from firing on the
wrong key on other layouts (on German, the US `-` position types `ß`/`?`) and
on macOS Option-composed characters. Requiring another modifier keeps a bare
`Shift+/` binding, which only a hand edit or import can produce, from taking
over typing `?`.

Alternative considered: map shifted characters back to unshifted ones
(`_` → `-`). Rejected: which character Shift produces depends on the layout,
while `event.code` is the layout-independent key position browsers and
Electron report for exactly this purpose, and it is what the issue asks for.

Alternative considered: use `event.code` for every shortcut. Rejected:
unshifted shortcuts already match by character, and on non-US layouts that
would change which key fires them.

**Prefer a character match.** `findCommandForKeyboardEvent` first looks for a
command whose shortcut matches `event.key`, and only then one that matches by
position. A user who bound `CmdOrCtrl+Shift+_` keeps it even when another
command keeps the default `CmdOrCtrl+Shift+-`, whatever order the commands
are listed in.

**Desktop forwards the key position.** `bindAppShortcuts` in
`electron/main.ts` builds the matcher's event from Electron's `Input`, which
carries `code`; it now forwards it. Boundary: this runs in the privileged main
process. No IPC, input or command is added; main still dispatches only
configured commands to the focused window, and the ⌘Q reservation (key `Q`
only) is unaffected.

**Desktop skips key repeats.** Now that `bindAppShortcuts` matches these
shortcuts, holding one in a window it serves would run the command on every
repeat. It still consumes a repeated press but sends no command, matching the
renderer's handler, which already ignores `event.repeat`. A side effect, consistent with every other bound
shortcut: in a menu-less Desktop window, pressing a bound split shortcut while
recording in Settings runs the command rather than being recorded.

## Risks / Trade-offs

- [On a non-US layout the default split shortcuts may still not fire in web
  clients, because the key in the US `-` or `\` position does not report `_`
  or `|` there] → unchanged from before; the user can record the keys they
  want, which then match on their own character.
- [In web clients on Windows and Linux, Ctrl+Shift+- no longer reaches the
  terminal as `^_` (readline undo)] → that is what binding it to split means,
  and Desktop project windows already behave this way through the native menu.
- [The Settings duplicate-binding badge compares strings, so
  `CmdOrCtrl+Shift+_` and `CmdOrCtrl+Shift+-` are not flagged though one press
  now matches both] → pre-existing; the character match wins, so the binding
  the user recorded runs.
- [Both spellings bound to different commands] → the character match wins in
  the shared matcher.
