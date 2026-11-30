# 0156 - Shared UI comes from one package measured against written rules

- Status: accepted
- Date: 2026-11-30
- Supersedes: none

## Context

Each screen styled its own controls and edges, so screens did not line up and every new one added a variant. Reviewing by eye did not hold the line.

## Decision

Tokens, layout parts, repeated controls, status marks and formatters live in `packages/design-system`. Product screens use them instead of drawing their own; a piece used in one place may stay where it is. The UI rules live in that package as the one written source for people, agents and automated checks. Page layout follows the pane's width and control size follows the pointer. The package holds no product logic and reaches no platform API.

## Consequences

A change to a control changes every screen at once. Geometry can be tested on the components rather than on each screen. A new repeated control belongs in the package, with a kitchen sink entry. Exceptions to a rule are recorded with the rules.
