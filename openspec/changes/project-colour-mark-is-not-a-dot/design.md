## Context

Four classes draw a project's colour beside its name, all as circles of 7–9px: `.compact-breadcrumb__swatch` (compact chrome row), `.compact-drawer__swatch` (switcher header, search results, Needs-you list), and `.project-switcher-button__swatch` / `.project-switcher-menu__swatch` (wide overflow switcher). Status dots (`StatusDot`, terminal tab dots, project tab activity dots) are circles of the same size, and green is one of their colours. The project's tile in the compact rail is a rounded square in the project colour.

## Goals / Non-Goals

**Goals:** a project colour can never be mistaken for a status, at a glance, at any colour.

**Non-Goals:** changing project colours, the status palette, or where swatches appear; removing the swatch.

## Decisions

1. **Shape, not colour, separates the two.** Users pick any project colour, including the status colours, so no colour rule can keep them apart. A rounded square echoes the project's own tile, so it reads as "this project", and every round mark stays a status.
2. **Remove it where the colour already surrounds the name.** The chrome row sits on a project-coloured band, and the switcher header is beside the selected project-coloured rail tile, so a mark there repeats the colour and only adds a dot-like shape. A user found even the square confusing there. In search results, the Needs-you list and the overflow switcher nothing else shows the colour, so the mark stays, as a square.
3. **One token for the corner.** `--tds-radius-mark` (2px) keeps product CSS free of a raw radius and gives every swatch the same corner.

## Risks / Trade-offs

- A 7–9px square is close to a circle on a low-density screen → the 2px corner keeps the edges visibly straight at those sizes.
