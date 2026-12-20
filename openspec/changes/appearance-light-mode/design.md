## Context

- `packages/design-system/src/styles.css` declares the `--tds-*` tokens with
  dark values on `:root`, repeats light values under
  `@media (prefers-color-scheme: light)`, and repeats the dark values for
  `.tds-dark` / `[data-joined-dark]`.
- The workspace (Home, sidebars, menus, terminal overlays, dialogs, in-page
  windows, What's New, app windows) carries `tds-dark` or `<Dark>` because its
  own CSS (`src/App.css` and others; `check:ui` counts 1,218 raw colours) is
  written dark. Settings is not held, so it follows the OS.
- Device settings reach every renderer through `useTerminalSettings`: Desktop
  pushes `device.settings.changed` to each window; the browser keeps them in
  localStorage. `packages/server-core/src/settings/classification.ts` decides
  which keys are device (`connection-host`) settings.
- Terminal colours come from `settings.theme` via `resolveTerminalTheme`
  (TerminalPanel, presentation updates, App, Recordings, Settings preview).
- Monaco uses `vs-dark`; MDXEditor/CodeMirror are styled dark; bot banners and
  app windows copy token values into sandboxed iframes.

Boundaries crossed:
- **Renderer ↔ Electron main**: main reads the appearance from the device
  settings it already persists; no new privileged API or IPC channel.
- **Server ↔ device settings**: the appearance is `connection-host`, so it
  never enters server state or reaches another device.
- **Sandboxed iframes** (bot banners, MCP app windows, What's New, Browser
  About `srcDoc`): they receive resolved colour values or a `theme` parameter,
  never script access to the host.
- **Script-free host documents** (loading, recovery, About): no script is
  added; About follows `prefers-color-scheme`, which `nativeTheme` drives.
- **Pop-out documents** (`public/popout.html`): a separate `<html>` that the
  opener writes the attribute to.

## Goals / Non-Goals

**Goals:** one appearance choice, applied everywhere, live; tokens as the single
source of colour for product screens; a light terminal palette; default
unchanged (Dark).

**Non-Goals:** per-project or per-window appearance; a high-contrast theme; the
startup loading state and recovery document (they stay the dark brand splash
that the connections spec fixes); third-party markup inside app windows and
bot banners beyond the tokens they are given; extension UI that draws its own
colours.

## Decisions

1. **One token set per theme, selected by `data-tds-theme`.**
   `:root, [data-tds-theme="dark"], .tds-dark, [data-joined-dark]` hold the
   dark set with `color-scheme: dark`; `[data-tds-theme="light"]` holds the
   light set with `color-scheme: light`; `@media (prefers-color-scheme: light)
   { :root:not([data-tds-theme]) }` repeats the light set for documents that
   state nothing (kitchen sink, docs). Values stay plain hex, so
   `getComputedStyle().getPropertyValue('--tds-…')` keeps returning a colour
   for banners, app windows and tests. A test keeps the two light copies equal.
   *Rejected:* `light-dark()` pairs — they read back as unresolved strings.

2. **Product CSS uses tokens only.** Raw colours in `src/**/*.css` become
   `--tds-*` tokens. A product colour with no token (tab bar ground, chrome
   backdrop, scrollbar thumb, terminal overlay chip, …) becomes a new semantic
   token in both sets. ADR-0126's `--status-*` alias `--tds-working`,
   `--tds-failed`, `--tds-done` and `--tds-disabled`. `tds-dark` / `<Dark>`
   holds are removed from product screens. Deliberate content colours (tab
   hues, the five loading dots, logo) stay literal. `check:ui`'s raw-colour
   count is lowered to the new total.

3. **The appearance is the device setting `appearance`**
   (`'dark' | 'light' | 'system'`, default `'dark'`), classified
   `connection-host` with `lightTheme`. It sits in the device place's
   Appearance category, section `appearance-mode`. Unknown values normalise to
   `dark`.

4. **One renderer module applies it.** `src/shared/appearance.ts` exports
   `resolveAppearance(setting, prefersLight)`, a store with
   `useResolvedAppearance()`, and `syncAppearance(setting)` which writes
   `data-tds-theme` to `<html>` (and any registered pop-out document) and, for
   System, follows `matchMedia('(prefers-color-scheme: light)')`.
   `useTerminalSettings` calls `syncAppearance` whenever the effective settings
   change, so every window that reads settings (main, Settings, auxiliary,
   phone) applies it with no extra wiring. Device settings changes are
   delivered even while the server is unreachable (the listener no longer
   waits on a server read). Before settings arrive, Desktop windows resolve
   from `prefers-color-scheme`, which `nativeTheme` already set to the choice;
   the browser reads its stored device settings synchronously.

5. **Electron follows the setting.** Main sets `nativeTheme.themeSource` from
   the device settings at start, on every save and when the file watcher sees
   an edit, and on `nativeTheme` `updated` calls `setBackgroundColor` and (on
   Windows) `setTitleBarOverlay` on open windows. The About document gains
   light colours under `prefers-color-scheme: light`; Browser About is given
   the resolved appearance.

6. **Light terminal palette is the device setting `lightTheme`**, same keys as
   `theme`, light defaults (background `tabThemeHue:96`, foreground `#1f2328`,
   ANSI colours chosen for ≥3:1 on the light ground). `themeForAppearance
   (settings, appearance)` returns settings whose `theme` is the palette for the
   appearance; every `resolveTerminalTheme` caller goes through it, and
   TerminalPanel re-applies options when the resolved appearance changes.
   Settings › Theme shows a Light palette group of `lightTheme.*` fields; the
   colour fallback lookup accepts both prefixes.

7. **Editors and embeds take the resolved appearance.** Monaco switches
   between `vs` and `vs-dark` (and a light/dark Terminay theme) live; the
   Documentation editor's CSS uses tokens and CodeMirror picks its light or
   dark theme; What's New passes `?theme=<resolved>`; bot banners and app
   windows receive the current token values and `color-scheme`.

## Risks / Trade-offs

- [Missed raw colours leave dark islands in Light] → E2E asserts the grounds of
  the main surfaces; screenshots of Home, a project, a menu and Settings in both
  appearances at 1280 and 390; `check:ui` count drops.
- [Default Dark changes Settings for light-OS users who saw it light] →
  accepted: one consistent appearance is the point; System restores it.
- [Brief dark loading splash before a light app] → accepted; the loading state
  is specified dark.
- [xterm WebGL keeps stale glyph colours after a theme change] → options are
  reassigned (which clears the atlas) and E2E checks the redraw.

## Migration Plan

No data migration: a missing `appearance` normalises to `dark` and a missing
`lightTheme` to its defaults. Rollback is a revert.

## Open Questions

None.
