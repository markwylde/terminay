## Why

On a phone the compact chrome row sits at the top of the screen, out of
thumb reach on a tall device (#1374). Users who hold the phone one-handed want
the row at the bottom, the way many phone apps place their navigation, while
everyone else keeps the row where it is today.

## What Changes

- A new device-local setting, **Header position** (Appearance → Phone layout),
  with the choices Top and Bottom. Top is the default, so nothing changes for
  a user who never touches it.
- With Bottom chosen, the compact chrome row (640px and narrower) is drawn
  along the bottom edge of the workspace, below the workspace content and the
  status bar when it is shown, instead of along the top.
- While the software keyboard is up, a bottom row is hidden, so the terminal's
  keyboard accessory row still sits directly on top of the keyboard and
  nothing is drawn between them or over them. The row returns when the
  keyboard is dismissed.
- Wider layouts ignore the setting: the desktop and wide browser chrome is
  unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-and-project-tabs`: the compact chrome row gains a device-local
  position preference, and a bottom row gives way to the software keyboard.

## Impact

- `src/types/settings.ts`, `src/terminalSettings.ts`: new
  `compactHeaderPosition` device setting (`'top' | 'bottom'`, default `'top'`)
  and its Settings field.
- `src/App.tsx`, `src/App.css`: place the compact row by the setting and hide
  a bottom row while the software keyboard is visible.
- A small shared software-keyboard visibility hook, reused by
  `src/components/TerminalPanel.tsx` so the row and the accessory agree on
  when the keyboard is up.
- E2E: new `e2e/compact-header-position.spec.ts` at 390px wide.
- No protocol, server, or security-boundary changes.
