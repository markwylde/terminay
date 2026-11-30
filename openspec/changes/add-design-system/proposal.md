## Why

Screens in Terminay do not line up with each other. The left edge, row height, dropdown, dialog, status dot and even the wording of a file size change from page to page, and phone and desktop drift apart further. There is nothing shared to build from: the styling is 37,000 lines of per-screen CSS, so each new screen makes it worse.

## What Changes

- A `packages/design-system` package holds the tokens, layout parts, controls and formatters every screen is built from.
- A kitchen sink opens with `npm run design-system` and shows every component in every state, at any width, for touch and mouse, with rulers.
- The 62 UI rules are written down once, in the package, with a do and a don't for each. The visual guide is kept beside them.
- An agent skill tells coding agents the rules and which component to use.
- No product screen changes in this change.

## Capabilities

### New Capabilities
- `design-system`: the shared components' layout, sizing, control, status and formatting contract, the kitchen sink, and the rules with their agent skill.

### Modified Capabilities

## Impact

- New: `packages/design-system`, `.agents/skills/terminay-ui` and its `.claude/skills` copy, one E2E spec.
- Touched: root `package.json` and lockfile, workspace aliases, boundary check, Dockerfiles that list workspace manifests.
- No new runtime dependency; React and lucide are already used.
