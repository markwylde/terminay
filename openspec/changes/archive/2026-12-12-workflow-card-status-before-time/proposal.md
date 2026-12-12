## Why

On Home's Workflows section in Stack, each card's line under the title reads "2h 5m elapsed · Waiting" or "35m 31s elapsed · Get CI green". The elapsed time comes first, so the eye lands on a number of varying width before what the workflow is doing, and the status starts at a different place on every card. The user wants to scan cards for what each is doing, so the status should lead and the elapsed time should follow it, set in the same line and type as the rest of that line (#1094).

## What Changes

- A Stack card's line under its title reads the project (when the cards are not grouped by project), then its current steps in words (what the issue calls the status), then the time: "Waiting · 2h 5m elapsed", "Waiting · not started", "Finished · finished in 30m", "Alpha · Get CI green · 35m 31s elapsed".
- The time follows the steps on the same line, after a visible " · ", in the line's own size, colour and baseline; the steps keep their emphasis. It is not pushed to the card's far edge. When the line is too narrow, the steps are shortened with an ellipsis and the time stays whole, grouped or not.
- No other surface changes: List keeps its Elapsed column last, columns and the narrow page keep their progress line.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-dashboard`: two new requirements: the order of a Stack card's progress line, and where its time sits.

## Impact

- `src/workspace/workflows/WorkflowsHome.tsx` and `WorkflowsHome.css`, `scripts/workflows-home-ui.test.mjs`, and the Home workflows end-to-end test.
- No server, protocol, or MCP change.
