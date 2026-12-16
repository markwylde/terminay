## Context

`WorkflowsWidget` draws one line: the current step in bold, then the label in grey, then the step bar. `NeedsYouWidget` draws the step as its title and the project and label beneath.

## Goals / Non-Goals

**Goals:** the label leads both widgets' workflow rows, as on the Workflows page.

**Non-Goals:** changing order, dial, counts, or what activating a row does; showing the workflow's name in the widgets.

## Decisions

1. **Two lines, label then step.** One line would shorten the step out of sight behind a long title. Each line shortens on its own.
2. **One function says the step.** It is used by both widgets, so "needs you", "failed", and "is next" read the same. A workflow with no steps has no second line; an unrestorable one leads with "Workflow could not be restored" and has its terminal's title beneath.
3. **No boundary is crossed.** The label and step are already in the client and are drawn as text nodes.

## Risks / Trade-offs

- [Each row is one line taller] → the widget scrolls as it does today.
