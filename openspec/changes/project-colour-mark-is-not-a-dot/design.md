## Context

Four classes draw a project's colour beside its name, all as circles of 7–9px: `.compact-breadcrumb__swatch` (compact chrome row), `.compact-drawer__swatch` (switcher header, search results, Needs-you list), and `.project-switcher-button__swatch` / `.project-switcher-menu__swatch` (wide overflow switcher). Status dots (`StatusDot`, terminal tab dots, project tab activity dots) are circles of the same size, and green is one of their colours. The project's tile in the compact rail is a rounded square in the project colour.

## Goals / Non-Goals

**Goals:** a project colour can never be mistaken for a status, at a glance, at any colour.

**Non-Goals:** changing project colours, the status palette, or where swatches appear; removing the swatch.

## Decisions

1. **Shape, not colour, separates the two.** Users pick any project colour, including the status colours, so no colour rule can keep them apart. A rounded square echoes the project's own tile, so it reads as "this project", and every round mark stays a status.
2. **Keep the swatch rather than remove it.** In the chrome row and the switcher's search and Needs-you lists it is the only sign of which project a line belongs to. Removing it only from the drawer header would leave the same confusion elsewhere.
3. **One token for the corner.** `--tds-radius-mark` (2px) keeps product CSS free of a raw radius and gives every swatch the same corner.

## Risks / Trade-offs

- A 7–9px square is close to a circle on a low-density screen → the 2px corner keeps the edges visibly straight at those sizes.
