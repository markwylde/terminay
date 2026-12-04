# ADR-0169: Content zoom is one root scale that content text opts into, and chrome never does

Status: accepted
Date: 2026-12-04
Supersedes: none

## Context

Terminay has no whole-window Electron zoom, on purpose: it would enlarge the sidebar, tab bars, toolbar buttons and status bar with the text. View › Zoom in / Zoom out / Reset zoom instead changed one app-wide level that terminals and the Documentation editor each read through their own subscription. Bot chat ignored it, and every new content surface would have had to repeat the subscription and pick its own scale (issue #825).

## Decision

1. **There is one content zoom level**, the existing app-wide `terminal.zoom` level, with its existing step, range and reset.
2. **The workspace UI publishes it once per window as `--content-zoom`** on the root element: the proportion the level adds to a default 13px terminal (`resolveTerminalZoomScale`). React code that must react to it (for example to re-measure) reads the same store, which writes the variable before it notifies.
3. **Content surfaces opt in with CSS** by multiplying their text sizes, `calc(<base> * var(--content-zoom, 1))`, and redefine design-system size tokens locally when package components sit inside the content. Workspace terminals, whose size is set in JavaScript, keep adding the level to their configured size.
4. **Chrome never opts in**: sidebar, tab bars, panel headers and their buttons, status bar, settings navigation.
5. **Panels are never scaled with CSS `zoom` or `transform`**, which break layout, hit-testing and scroll measurement.

## Consequences

- A new content surface follows zoom with stylesheet changes only, and cannot drift from terminals' step.
- Surfaces with no published scale (browser and phone hosts get no `terminal.zoom`) fall back to 1.
- Each opted-in rule must be written with the multiplier; a forgotten rule stays fixed, so content surfaces need a test that a text size changes and a chrome size does not.
