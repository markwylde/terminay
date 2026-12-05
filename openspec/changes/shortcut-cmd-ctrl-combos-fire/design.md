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

- macOS: Command required ⇔ `CmdOrCtrl` or `Meta`; Control required ⇔ `Ctrl`.
- Windows/Linux: Control required ⇔ `CmdOrCtrl` or `Ctrl`; Meta required ⇔ `Meta`.

Alt and Shift are compared directly, as before. This is the inverse of what the
recorder does, so recording then matching round-trips by construction. It also
matches Electron's own reading of these tokens, so a binding means the same keys
in the native menu and in the input handler.

Alternative considered: keep the "primary pressed" flag and special-case the
two combined combinations. Rejected: it keeps the exclusive check that caused
the bug and leaves the equivalence between recorder and matcher implicit.

**Parse the accelerator the way the recorder writes it.** The matcher uses the
module's `splitAccelerator` (which keeps a `+` key) and compares the event key
after the same alias mapping the recorder applies (`Escape` → `Esc`, `' '` →
`Space`).

**Reserve ⌘Q by the keys it resolves to.** `isReservedSystemAccelerator`
reports a macOS accelerator as reserved when its key is `Q`, it requires
Command, and it requires no Control, Alt or Shift — whatever tokens spell
Command. Settings validation, the matcher and the native-menu filter all call
it, so one rule covers all three.

Boundary: `electron/main.ts` runs this module in the privileged main process,
and the ⌘Q reservation is what keeps a configured binding from taking the
system quit key in a native menu. The change narrows, never widens, what main
accepts: no new IPC, input or command reaches main, and Desktop still
dispatches only configured commands to the focused window.

## Risks / Trade-offs

- [Hand-written bindings that never fired now fire: `Meta+K` on macOS fires on
  ⌘K, and `Ctrl+K` on Windows/Linux fires on Ctrl+K (for example a macOS ⌃K
  binding synced through server settings)] → this is the meaning Electron
  already gives those accelerators in native menus. If one duplicates another
  command's keys, the first command in command order wins, as with any
  duplicate; the recorder never produces such a duplicate on its own platform.
- [Settings' duplicate badge compares accelerator strings, so it does not flag
  `Meta+K` against `CmdOrCtrl+K` on macOS] → left as is; out of scope.
