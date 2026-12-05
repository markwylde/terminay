## Context

`src/keyboardShortcuts.ts` owns shortcut recording
(`acceleratorFromKeyboardEvent`), matching (`eventMatchesAccelerator`) and the
macOS ⌘Q reservation (`isReservedSystemAccelerator`). The renderer
(`src/App.tsx`) and Desktop's privileged main process (`electron/main.ts`:
`before-input-event` dispatch and native menu accelerators via
`getMenuShortcut`) import these same functions.

The recorder maps the platform's primary modifier to `CmdOrCtrl` and the
other one to `Ctrl` (macOS) or `Meta` (Windows/Linux), so ⌘⌃K records as
`CmdOrCtrl+Ctrl+K` and Ctrl+Meta+K as `CmdOrCtrl+Meta+K`. The matcher computes
"primary pressed" as `metaKey && !ctrlKey` (macOS) or `ctrlKey && !metaKey`
(Windows/Linux), so the event for either combination reports the primary as
not pressed and the shortcut never matches. The matcher also splits on every
`+`, so `CmdOrCtrl++` yields an empty key and never matches.

## Goals / Non-Goals

**Goals:**

- Every accelerator the recorder can produce matches the event it was recorded
  from, on both platforms.
- An unnamed modifier still prevents a match; a named one still must be held.
- ⌘Q stays reserved on macOS however the accelerator spells it.

**Non-Goals:**

- Changing how shortcuts are recorded, stored, displayed or validated, or the
  Settings duplicate-binding badge.
- Native menu items that hardcode their own accelerators
  (`electron/terminayMenu.ts`); that is a separate defect.
- Electron end-to-end coverage: both dispatchers call the same pure matcher,
  which the unit test covers exhaustively.

## Decisions

**Map accelerator modifiers to physical keys, then compare each key once.**
The matcher derives two required booleans — Control held, Meta/Command held —
from the accelerator and the platform, and compares each against the event:

- macOS: Command required ⇔ `CmdOrCtrl`; Control required ⇔ `Ctrl`.
- Windows/Linux: Control required ⇔ `CmdOrCtrl`; Meta required ⇔ `Meta`.

Alt and Shift are compared directly, as before. This is the inverse of what the
recorder does, so recording then matching round-trips by construction.

**The other platform's spelling keeps its meaning.** The recorder never writes
`Meta` on macOS or `Ctrl` on Windows/Linux; such a binding arrives only by
hand, by import or through MCP settings. Alongside `CmdOrCtrl` it names the
same key and adds nothing; on its own it matches nothing. Both are what the
matcher already did, so this fix makes no hand-written binding start firing.

Alternative considered: read `Meta` as Command on macOS and `Ctrl` as
Control elsewhere, as Electron's native menus do. Rejected: a binding such as
`Meta+C` would then take ⌘C away from copy in every window, a new way for a
stray binding to break system keys that this bug fix does not need.

Alternative considered: keep the "primary pressed" flag and special-case the
two combined combinations. Rejected: it keeps the exclusive check that caused
the bug and leaves the equivalence between recorder and matcher implicit.

**Parse the accelerator the way the recorder writes it.** The matcher uses the
module's `splitAccelerator` (which keeps a `+` key) and compares the event key
after the same alias mapping the recorder applies (`Escape` → `Esc`, `' '` →
`Space`). Shortcut labels split the same way, so a `+`-key shortcut shows its
key.

**Reserve ⌘Q however Command is spelled.** `isReservedSystemAccelerator`
reports a macOS accelerator as reserved when its key is `Q`, it names
`CmdOrCtrl` or `Meta`, and it names no Control, Alt or Shift. `Meta` counts
here because Electron's native menus read it as Command. The matcher and the
native-menu filter (`getMenuShortcut` in `electron/main.ts`) both call it;
the Settings recorder already refuses ⌘Q when it is pressed.

Boundary: `electron/main.ts` runs this module in the privileged main process,
and the ⌘Q reservation is what keeps a configured binding from taking the
system quit key in a native menu. The change narrows, never widens, what main
accepts: no new IPC, input or command reaches main, and Desktop still
dispatches only configured commands to the focused window.

## Risks / Trade-offs

- [A hand-written `Meta+K` on macOS or `Ctrl+K` on Windows/Linux still does
  nothing in the input handler, while Electron may show it on a native menu
  item] → unchanged from before; the recorder never produces it.
- [Pre-existing, out of scope: Shift with a symbol key reports the shifted
  character, Option on macOS composes a different character, a bare key can be
  recorded, and the native menu is given `+` rather than `Plus`] → separate
  defects; this change neither causes nor worsens them.
