## Context

The renderer has about 200 components and 37,000 lines of CSS with no shared tokens. The rules were agreed as a visual guide with 62 do and don't pairs. ADRs 0151-0155 concern bots and agents and do not constrain this.

## Goals / Non-Goals

**Goals:** components that make the rules the easy path; a place to see them; rules agents can read.

**Non-Goals:** changing product screens (later changes), a theme editor, publishing the package.

## Decisions

- **Plain CSS and React, no styling library.** The app already ships plain CSS. Classes are prefixed `tds-` and tokens `--tds-`, so both stylings can live together during adoption. Alternative: CSS modules, rejected because the package is compiled by `tsc`, which cannot emit them.
- **Container queries for layout, a pointer media query for size.** `Page` is the container. `DesignRoot` carries an optional pointer override, which lets the kitchen sink show touch on a desktop without emulation.
- **Overlays follow the window.** A sheet covers a window's bottom, so menus choose sheet or joined menu from the root's width, not the pane's. Overlays portal into `DesignRoot`, so a frame in the kitchen sink behaves as a window.
- **Our own choice control, not native `select`.** A joined menu, search and status marks cannot be drawn with a native one. It implements the ARIA listbox keyboard pattern.
- **Rules are Markdown, six files by chapter.** The kitchen sink renders them, the skill links them, and later CI gives them to a reviewer. The guide stays a static page, and a test keeps its numbers and titles equal.
- **Boundary.** The package is renderer code and untrusted. It gets no IPC, network or storage; the boundary check forbids platform modules in it.

## Risks / Trade-offs

- [Two stylings at once] → prefixed classes, and adoption follows directly.
- [Custom choice loses native accessibility] → ARIA listbox tests with the keyboard, focus return and labels.
- [Guide and components drift] → geometry is measured on the components themselves.

## Open Questions

None. Dark is the only theme shipped here. Screens that have a light theme are settled when they are adopted.
