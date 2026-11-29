## Why

On the Home overview the Workflows widget leads with the current step, so rows read "Implement" and "Code Review" in bold and the task each is for is in grey after it. The Workflows page leads with the task. A user scanning Home has to read the grey text to find their task.

## What Changes

- In the Workflows widget, a row's first line is the workflow's label. Its second line is the current step in words, less prominent. The dial, step bar, count, and time are unchanged.
- In the Needs you widget, a workflow's row leads with its label, then what it needs and its project.
- Two scenarios of the label requirement are reworded to read correctly, and the phone page scenario places the name and terminal below the heading, as the page does.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-dashboard`: the Workflows and Needs you widgets' workflow rows, and the wording of a workflow's label on Home.

## Impact

- `src/workspace/homeOverviewWidgets.tsx`, its unit tests, and the Home workflows end-to-end test.
- No server, protocol, or MCP change.
