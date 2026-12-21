## Why

Terminay's main window is dark whatever the user wants. Settings and a few
shared parts follow the operating system's light or dark setting, so a person
on a light desktop sees a light Settings window next to a dark workspace, and
nobody can choose either look (#1366). Every screen should honour one
appearance the user picks: Dark, Light, or System.

The technical cause is that the design-system tokens already carry light values,
but they are chosen by `prefers-color-scheme` alone, and the workspace pins
itself dark with `tds-dark` because most of its own CSS is written in hard-coded
dark colours. The terminal palette has no light variant at all.

## What Changes

- A new **Appearance** setting (Dark, Light, System) in Settings › Appearance.
  Dark is the default, so nothing changes until the user picks another value.
  System follows the operating system and changes live when it does.
- The design system declares one token set per theme, and the appearance
  selects one with `data-tds-theme` on the document (or any subtree). A subtree can still be held
  to one palette (`tds-dark`, `data-tds-theme`), but product screens stop
  holding themselves dark.
- Every product screen (main window, tab bar, sidebar, Home, terminals and
  their overlays, popups, menus, dialogs, Settings, the phone layout, app
  windows) takes its colours from tokens, so it follows the appearance.
  New tokens are added to the design system where a product colour had none.
- A light terminal palette: terminals use the dark palette in Dark and a
  separate, editable light palette in Light. Tab-hue backgrounds are re-lit to
  suit the light palette.
- Editors (Monaco, Documentation), What's New, bot banners and app windows are
  given the resolved appearance.
- The Desktop host applies the appearance to native window chrome and the About
  window. The startup loading state stays the dark brand splash.

## Capabilities

### New Capabilities
- `appearance`: the user's Dark/Light/System choice, how it reaches every
  screen and window, and the light terminal palette.

### Modified Capabilities
- `design-system`: tokens are chosen by the stated appearance rather than only
  by the system's colour setting; the held-dark surface and the field-in-a-card
  scenarios are defined against the appearance.
- `documentation-sidebar-and-editor`: editor controls, popups and fenced code
  blocks use the Documentation surface's palette, which follows the appearance,
  instead of always dark.

## Impact

- `packages/design-system/src/styles.css` (token sets), rule 2, visual guide,
  `terminay-ui` skill, kitchen sink.
- `packages/server-core/src/settings/classification.ts` (device authority).
- `src/terminalSettings.ts` (new `appearance` and `lightTheme` device settings,
  Settings fields), the settings window.
- Renderer bootstrap for every entry point (Desktop main window, Settings and
  auxiliary windows, web/phone client) applies the appearance to `<html>`.
- Product CSS across `src/` (App.css, file viewer, folder viewer, web, shared
  shell, etc.) moves from hard-coded colours to tokens; `tds-dark` pins removed.
- `src/components/TerminalPanel.tsx` picks the palette for the appearance.
- `electron/`: `nativeTheme.themeSource` follows the setting; host documents
  follow `prefers-color-scheme`.
- E2E: `e2e/appearance.spec.ts`, plus screenshots of both appearances.
