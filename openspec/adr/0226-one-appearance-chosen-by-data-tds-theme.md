# ADR-0226: One appearance, chosen by data-tds-theme

Status: accepted
Date: 2026-12-20
Supersedes: none

## Context

The design-system tokens had a dark block, a light block under
`prefers-color-scheme`, and a third copy of the dark values for surfaces held
dark. Product screens held themselves dark because their CSS used hard-coded
colours, so a user could not choose light or dark (#1366).

## Decision

- The design system declares one token set per theme: a dark set and a light
  set of `--tds-*` colours, as plain colour values.
- `data-tds-theme="light"` or `"dark"` selects a set for the element and its
  subtree. The dark set also applies to `.tds-dark` and `[data-joined-dark]`.
  A document whose root states no theme follows `prefers-color-scheme`.
  Each set also sets `color-scheme`, so native controls and scrollbars agree.
- The user's appearance (`dark`, `light`, `system`) is a device-owned setting
  (connection-host authority). Each renderer window resolves it, with
  `prefers-color-scheme` for System, and writes the result to
  `<html data-tds-theme>`; popped-out documents get the same attribute.
  Electron mirrors the setting into `nativeTheme.themeSource`.
- Product CSS takes colours from tokens. A colour with no token gets a new
  semantic token in both sets, never a product-local override. JavaScript
  surfaces that cannot read CSS (xterm, Monaco, iframes) are given the
  resolved appearance explicitly.

Alternatives rejected:

- **`light-dark()` pairs selected by `color-scheme`.** One declaration per
  token, but an unregistered custom property then reads back as the literal
  `light-dark(…)` string, which breaks every consumer that copies token values
  into an iframe or a canvas (bot banners, MCP app windows, tests).
- **Only `nativeTheme.themeSource`.** Works for Desktop documents but not the
  browser and phone client, and cannot scope a subtree.
- **Per-screen light overrides.** This is what left the workspace dark.

## Consequences

- A new screen is themed by using tokens; a hard-coded colour is a bug, and
  `check:ui` counts them.
- The light set appears twice in CSS (for `[data-tds-theme="light"]` and for
  the no-theme media query); a design-system test keeps the two equal.
- The resolved appearance, not `system`, is what CSS and JavaScript read, so
  they never disagree.
