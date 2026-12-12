## ADDED Requirements

### Requirement: A Stack card's progress line

In Stack, the line under a workflow card's label SHALL show, in this order and separated by " · ": the workflow's project, unless the cards are grouped by project; its current steps in words, as its terminal's strip says them; and the time since its first step started, as "<time> elapsed", "finished in <time>" once the workflow is finished, or "not started" before any step has started. A workflow that could not be restored SHALL show only its project there.

#### Scenario: A running workflow

- **WHEN** Home's Workflows section shows in Stack, ungrouped, a workflow of project "Alpha" whose current step is "Get CI green" and whose first step started 35 minutes ago
- **THEN** its card's line under the label reads "Alpha · Get CI green · 35m elapsed"

#### Scenario: Grouped by project

- **WHEN** the same workflow is shown in Stack grouped by project
- **THEN** its card's line reads "Get CI green · 35m elapsed"

#### Scenario: A step needs the user

- **WHEN** a workflow grouped by project has the step "Approve rollout" needing input and started 12 minutes ago
- **THEN** its card's line reads "Approve rollout needs you · 12m elapsed", with "Approve rollout" in the alert colour

#### Scenario: Not started

- **WHEN** a workflow of project "Alpha" has no step started, shown ungrouped
- **THEN** its card's line reads "Alpha · Waiting · not started"

#### Scenario: A finished workflow

- **WHEN** a finished workflow that took 30 minutes is shown in Stack grouped by project
- **THEN** its card's line reads "Finished · finished in 30m"

### Requirement: A Stack card's time follows its steps

On a Stack card's progress line, the time SHALL follow the current steps directly, after a visible " · ", in the line's own size and colour and on the same baseline, and SHALL NOT be pushed to the card's trailing edge. The current steps SHALL keep their own emphasis. When the line is too narrow for all of it, the current steps SHALL be shortened with an ellipsis before the time is, whether or not the project is shown.

#### Scenario: The time sits after the steps

- **WHEN** a Stack card is wider than its progress line's words
- **THEN** the time starts right after the steps' " · ", at the line's font size and colour and on the steps' baseline, not at the card's trailing edge

#### Scenario: A narrow card

- **WHEN** a Stack card's progress line, with or without its project, is narrower than its steps and time together
- **THEN** the steps are shortened with an ellipsis and the time is shown whole
