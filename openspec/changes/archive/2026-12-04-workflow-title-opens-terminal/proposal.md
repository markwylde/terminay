## Why

On Home's Workflows section, each workflow column has an **Open** button beside its heading. The button takes a fixed slice of the header's width all the way down its side. A long workflow title wraps early next to empty space, and the header grows taller than it needs to be (#839).

## What Changes

- Remove the **Open** button from every workflow column.
- Make the column's heading, the workflow's label, the control that opens its terminal. It is the design system's quiet `Button`, so it can be reached with Tab and activated with Enter or Space. Its spoken name starts with the label and then says it opens the terminal. It is underlined on hover, shows a focus ring, is touch-sized, and opens the terminal exactly as the Open button did.
- The heading now has the column's full width, so a title wraps only when the column is too narrow for it.
- An unrestorable column's heading, "Workflow could not be restored", is its open control.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-dashboard`: the Workflows section's open control is the column's heading, not a separate button, including on a narrow width and for an unrestorable column.

## Impact

- `src/workspace/workflows/WorkflowsHome.tsx` and `WorkflowsHome.css`.
- `scripts/workflows-home-ui.test.mjs`, which asserts the column's markup. A new end-to-end test, `e2e/home-workflow-title-open.spec.ts`, covers the heading's width and opening from it. `e2e/home-workflows.spec.ts` keeps working through the `data-workflows-home-open` hook, which moves to the heading.
- No server, protocol, or MCP change. The phone detail page's **Open terminal** button does not change.
